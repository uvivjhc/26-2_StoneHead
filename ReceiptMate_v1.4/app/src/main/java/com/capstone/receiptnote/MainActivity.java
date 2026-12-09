package com.capstone.receiptnote;

import android.app.Activity;
import android.content.Intent;
import android.content.IntentSender;
import android.content.ClipData;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import androidx.core.content.FileProvider;
import androidx.exifinterface.media.ExifInterface;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import com.google.mlkit.vision.text.TextRecognizer;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.File;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Offline OCR on Android: emits each ML Kit Text.Element with a precise bounding box. */
public final class MainActivity extends Activity {
    private static final int CAMERA=501,GALLERY=502,DOC_SCAN=503;
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private WebView web;
    private Bitmap working;
    private File cameraFile;
    private TextRecognizer korean,latin;
    private ReceiptDatabase database;
    private boolean busy=false;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        database=new ReceiptDatabase(this);
        korean=TextRecognition.getClient(new KoreanTextRecognizerOptions.Builder().build());
        latin=TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        getWindow().setStatusBarColor(Color.rgb(247,246,255));
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web=new WebView(this);
        web.setBackgroundColor(Color.rgb(247,246,255));
        WebSettings w=web.getSettings();w.setJavaScriptEnabled(true);w.setDomStorageEnabled(true);
        w.setAllowFileAccess(true);w.setAllowContentAccess(false);
        w.setAllowFileAccessFromFileURLs(false);w.setAllowUniversalAccessFromFileURLs(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,String url){return !url.startsWith("file:///android_asset/");}
            @Override public boolean shouldOverrideUrlLoading(WebView v,android.webkit.WebResourceRequest req){return !req.getUrl().toString().startsWith("file:///android_asset/");}
        });
        web.addJavascriptInterface(new Bridge(),"Android");
        setContentView(web);web.loadUrl("file:///android_asset/index.html");
    }
    private void js(String source){runOnUiThread(()->{if(web!=null)web.evaluateJavascript(source,null);});}
    private void error(String message){js("App.onError("+JSONObject.quote(message)+");");}

    private void openScanner(){
        if(busy)return;
        try {
            GmsDocumentScannerOptions opt=new GmsDocumentScannerOptions.Builder().setGalleryImportAllowed(true).setPageLimit(1)
                .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
                .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL).build();
            GmsDocumentScanner client=GmsDocumentScanning.getClient(opt);
            client.getStartScanIntent(this)
                .addOnSuccessListener(sender->{try {startIntentSenderForResult(sender,DOC_SCAN,null,0,0,0);}
                    catch(IntentSender.SendIntentException e){error("스캐너를 열지 못해 기본 카메라로 전환합니다.");openCamera();}})
                .addOnFailureListener(e->{error("문서 스캐너를 사용할 수 없어 기본 카메라로 전환합니다.");openCamera();});
        }catch(RuntimeException | LinkageError e){error("스캐너를 지원하지 않아 기본 카메라로 전환합니다.");openCamera();}
    }
    private void openCamera(){
        if(busy)return;
        try{
            File dir=getExternalFilesDir(Environment.DIRECTORY_PICTURES);
            if(dir==null||!dir.exists()&&!dir.mkdirs())throw new IllegalStateException("사진 폴더를 만들 수 없습니다.");
            cameraFile=new File(dir,"receipt_"+System.currentTimeMillis()+".jpg");
            Uri uri=FileProvider.getUriForFile(this,getPackageName()+".fileprovider",cameraFile);
            Intent intent=new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT,uri);
            intent.setClipData(ClipData.newRawUri("receipt",uri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(intent,CAMERA);
        }catch(Exception e){error("카메라를 열지 못했습니다: "+e.getMessage());}
    }
    private void openGallery(){
        if(busy)return;
        try{
            Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/*");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(i,GALLERY);
        }catch(Exception e){error("갤러리를 열지 못했습니다: "+e.getMessage());}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=CAMERA&&request!=GALLERY&&request!=DOC_SCAN)return;
        if(result!=RESULT_OK){js("App.onCancelled();");return;}
        Uri uri=null;boolean corrected=request==DOC_SCAN;
        if(request==DOC_SCAN){
            try{GmsDocumentScanningResult r=GmsDocumentScanningResult.fromActivityResultIntent(data);
                if(r!=null&&r.getPages()!=null&&!r.getPages().isEmpty())uri=r.getPages().get(0).getImageUri();}
            catch(Exception e){error("문서 스캔 결과를 열 수 없습니다.");return;}
        }else if(request==CAMERA){if(cameraFile!=null&&cameraFile.exists()&&cameraFile.length()>0)uri=Uri.fromFile(cameraFile);}
        else if(data!=null)uri=data.getData();
        if(uri==null){error("영수증 사진을 찾지 못했습니다.");return;}
        openImage(uri,corrected);
    }
    private void openImage(Uri uri,boolean corrected){
        js("App.onImageLoading();");
        executor.execute(()->{
            try {
                Bitmap raw=decodeImage(uri);
                Bitmap loaded=corrected?raw:ReceiptImageEnhancer.autoFlatten(raw);
                final boolean geometryCorrected=corrected||loaded!=raw;
                if(raw!=loaded&&!raw.isRecycled())raw.recycle();
                Bitmap preview=resize(loaded,1000);
                ByteArrayOutputStream out=new ByteArrayOutputStream();preview.compress(Bitmap.CompressFormat.JPEG,78,out);
                String base64=android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP);
                String data="data:image/jpeg;base64,"+base64;
                if(preview!=loaded)preview.recycle();
                runOnUiThread(()->{
                    if(working!=null&&working!=loaded&&!working.isRecycled())working.recycle();
                    working=loaded;
                    js("App.onImageReady("+JSONObject.quote(data)+","+geometryCorrected+");");
                });
            }catch(Exception | OutOfMemoryError e){error("이미지 처리 실패: "+e.getMessage());}
        });
    }
    private Bitmap decodeImage(Uri uri)throws Exception{
        BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
        try(InputStream in=getContentResolver().openInputStream(uri)){BitmapFactory.decodeStream(in,null,o);}
        if(o.outWidth<=0||o.outHeight<=0)throw new IllegalArgumentException("지원되지 않는 JPG/PNG 이미지입니다.");
        BitmapFactory.Options opts=new BitmapFactory.Options();opts.inPreferredConfig=Bitmap.Config.ARGB_8888;
        opts.inSampleSize=1;while(Math.max(o.outWidth,o.outHeight)/opts.inSampleSize>3400)opts.inSampleSize*=2;
        Bitmap b;try(InputStream in=getContentResolver().openInputStream(uri)){b=BitmapFactory.decodeStream(in,null,opts);}
        if(b==null)throw new IllegalArgumentException("이미지를 읽을 수 없습니다.");
        int angle=0;
        try(InputStream in=getContentResolver().openInputStream(uri)){
            if(in!=null){int ex=new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION,ExifInterface.ORIENTATION_NORMAL);
                if(ex==ExifInterface.ORIENTATION_ROTATE_90)angle=90;
                else if(ex==ExifInterface.ORIENTATION_ROTATE_180)angle=180;
                else if(ex==ExifInterface.ORIENTATION_ROTATE_270)angle=270;
            }
        }catch(Exception ignored){}
        if(angle!=0){Matrix m=new Matrix();m.postRotate(angle);Bitmap rotated=Bitmap.createBitmap(b,0,0,b.getWidth(),b.getHeight(),m,true);if(rotated!=b)b.recycle();b=rotated;}
        return b;
    }
    private static Bitmap resize(Bitmap original,int max){int big=Math.max(original.getWidth(),original.getHeight());if(big<=max)return original;
        float r=(float)max/big;return Bitmap.createScaledBitmap(original,Math.max(1,Math.round(original.getWidth()*r)),Math.max(1,Math.round(original.getHeight()*r)),true);}
    private static Bitmap contrast(Bitmap src){
        Bitmap dst=Bitmap.createBitmap(src.getWidth(),src.getHeight(),Bitmap.Config.ARGB_8888);
        ColorMatrix gray=new ColorMatrix();gray.setSaturation(0);
        ColorMatrix boost=new ColorMatrix(new float[]{1.25f,0,0,0,-25,0,1.25f,0,0,-25,0,0,1.25f,0,-25,0,0,0,1,0});
        gray.postConcat(boost);Paint paint=new Paint(Paint.FILTER_BITMAP_FLAG);paint.setColorFilter(new ColorMatrixColorFilter(gray));
        new Canvas(dst).drawBitmap(src,0,0,paint);return dst;
    }
    /** Perspective correction of selected normalized quadrilateral: TL,TR,BR,BL. */
    private static Bitmap rectify(Bitmap image,String crop)throws Exception{
        JSONObject json=new JSONObject(crop);JSONArray corners=json.optJSONArray("corners");
        if(corners==null||corners.length()!=4)return resize(image,3200);
        float[] from=new float[8];double[][] a=new double[4][2];
        for(int i=0;i<4;i++){
            JSONObject v=corners.getJSONObject(i);double x=v.getDouble("x"),y=v.getDouble("y");
            if(!Double.isFinite(x)||!Double.isFinite(y)||x<0||y<0||x>1||y>1)throw new IllegalArgumentException("모서리를 영수증 영역 안에 지정하세요.");
            a[i][0]=x*image.getWidth();a[i][1]=y*image.getHeight();
            from[2*i]=(float)a[i][0];from[2*i+1]=(float)a[i][1];
        }
        double area=0;double sign=0;
        for(int i=0;i<4;i++){
            double[] p=a[i],q=a[(i+1)%4],r=a[(i+2)%4];
            area+=p[0]*q[1]-q[0]*p[1];
            double cross=(q[0]-p[0])*(r[1]-q[1])-(q[1]-p[1])*(r[0]-q[0]);
            if(Math.abs(cross)<0.5||sign!=0&&Math.signum(cross)!=sign)throw new IllegalArgumentException("모서리가 교차하거나 선택 영역이 너무 작습니다.");
            sign=Math.signum(cross);
        }
        if(Math.abs(area)/2<image.getWidth()*image.getHeight()*.03)throw new IllegalArgumentException("영수증 영역이 너무 작습니다.");
        int width=(int)Math.max(Math.hypot(a[1][0]-a[0][0],a[1][1]-a[0][1]),Math.hypot(a[2][0]-a[3][0],a[2][1]-a[3][1]));
        int height=(int)Math.max(Math.hypot(a[3][0]-a[0][0],a[3][1]-a[0][1]),Math.hypot(a[2][0]-a[1][0],a[2][1]-a[1][1]));
        double ratio=Math.min(1.0,3200.0/Math.max(width,height));width=(int)Math.max(40,width*ratio);height=(int)Math.max(40,height*ratio);
        float[] target={0,0,width-1,0,width-1,height-1,0,height-1};Matrix m=new Matrix();
        if(!m.setPolyToPoly(from,0,target,0,4))throw new IllegalArgumentException("원근 변환을 적용할 수 없습니다.");
        Bitmap dst=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888);Canvas canvas=new Canvas(dst);canvas.drawColor(Color.WHITE);
        canvas.drawBitmap(image,m,new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG));return dst;
    }
    private static JSONArray elementBoxes(Text t){
        JSONArray out=new JSONArray();if(t==null)return out;
        for(Text.TextBlock block:t.getTextBlocks())for(Text.Line line:block.getLines()){
            if(line.getElements().isEmpty()){Rect rect=line.getBoundingBox();addBox(out,line.getText(),rect,line.getAngle(),line.getConfidence());}
            else for(Text.Element e:line.getElements())addBox(out,e.getText(),e.getBoundingBox(),line.getAngle(),e.getConfidence());
        }
        return out;
    }
    private static void addBox(JSONArray out,String text,Rect rect,float angle,float confidence){
        if(rect==null||text==null||text.trim().isEmpty())return;
        try{JSONObject o=new JSONObject();o.put("text",text);o.put("x",rect.left);o.put("y",rect.top);
            o.put("w",rect.width());o.put("h",rect.height());o.put("angle",angle);o.put("confidence",confidence);out.put(o);
        }catch(Exception ignored){}
    }
    private void recognize(String crop,boolean detailed){
        if(busy)return;
        if(working==null||working.isRecycled()){error("영수증 이미지를 먼저 선택해 주세요.");return;}
        busy=true;js("App.onProgress('영수증 표 위치를 분석하고 있어요…',14);");
        executor.execute(()->{
            try{
                Bitmap prepared=rectify(working,crop);
                runOnUiThread(()->korean.process(InputImage.fromBitmap(prepared,0))
                    .addOnSuccessListener(original->nextPass(prepared,original,detailed))
                    .addOnFailureListener(e->{busy=false;error("한국어 OCR 오류: "+e.getMessage());if(prepared!=working&&!prepared.isRecycled())prepared.recycle();}));
            }catch(Exception | OutOfMemoryError e){busy=false;error("원근 보정 오류: "+e.getMessage());}
        });
    }
    private void nextPass(Bitmap prepared,Text original,boolean detailed){
        if(!detailed){complete(prepared,original,null);return;}
        js("App.onProgress('문자를 보정하고 위치를 비교하고 있어요…',58);");
        executor.execute(()->{
            Bitmap corrected=null;
            try{corrected=ReceiptImageEnhancer.clahe(prepared);}
            catch(Exception | LinkageError | OutOfMemoryError ignored){}
            if(corrected==null||corrected==prepared)try{corrected=contrast(prepared);}catch(Exception | OutOfMemoryError ignored){}
            if(corrected==null){runOnUiThread(()->complete(prepared,original,null));return;}
            Bitmap finalCorrected=corrected;
            runOnUiThread(()->korean.process(InputImage.fromBitmap(finalCorrected,0))
                .addOnSuccessListener(enhanced->{if(!finalCorrected.isRecycled())finalCorrected.recycle();complete(prepared,original,enhanced);})
                .addOnFailureListener(e->{if(!finalCorrected.isRecycled())finalCorrected.recycle();complete(prepared,original,null);}));
        });
    }
    private void complete(Bitmap prepared,Text original,Text enhanced){
        js("App.onProgress('영문 상호명 보완 확인 중…',82);");
        latin.process(InputImage.fromBitmap(prepared,0))
            .addOnSuccessListener(english->sendResults(prepared,original,enhanced,english.getText()))
            .addOnFailureListener(e->sendResults(prepared,original,enhanced,""));
    }
    private void sendResults(Bitmap prepared,Text original,Text enhanced,String englishText){
        try{
            JSONObject data=new JSONObject();JSONArray candidates=new JSONArray();
            JSONObject a=new JSONObject();a.put("source","한국어 원본");a.put("text",original.getText());a.put("elements",elementBoxes(original));candidates.put(a);
            if(enhanced!=null){JSONObject b=new JSONObject();b.put("source","명암 보정");b.put("text",enhanced.getText());b.put("elements",elementBoxes(enhanced));candidates.put(b);}
            data.put("candidates",candidates);
            // Latin is used for store-name fallback only, not the item table.
            data.put("englishText",englishText);
            js("App.onOcrComplete("+data.toString()+");");
        }catch(Exception e){error("OCR 결과를 표시할 수 없습니다: "+e.getMessage());}
        finally{busy=false;if(prepared!=working&&!prepared.isRecycled())prepared.recycle();}
    }
    public final class Bridge {
        @JavascriptInterface public String getRecords(){return database.getRecords();}
        @JavascriptInterface public String saveRecord(String json){return database.saveRecord(json);}
        @JavascriptInterface public boolean deleteRecord(long id){return database.deleteRecord(id);}
        @JavascriptInterface public void openScanner(){runOnUiThread(MainActivity.this::openScanner);}
        @JavascriptInterface public void openCamera(){runOnUiThread(MainActivity.this::openCamera);}
        @JavascriptInterface public void openGallery(){runOnUiThread(MainActivity.this::openGallery);}
        @JavascriptInterface public void startOcr(String crop,boolean detailed){runOnUiThread(()->MainActivity.this.recognize(crop,detailed));}
        @JavascriptInterface public void clearImage(){runOnUiThread(()->{
            if(busy)return;if(working!=null&&!working.isRecycled())working.recycle();working=null;
            if(cameraFile!=null&&cameraFile.exists())cameraFile.delete();cameraFile=null;
        });}
        @JavascriptInterface public int getBudget(){return getSharedPreferences("receipt_settings",MODE_PRIVATE).getInt("budget",400000);}
        @JavascriptInterface public void setBudget(int value){getSharedPreferences("receipt_settings",MODE_PRIVATE).edit().putInt("budget",Math.max(0,value)).apply();}
    }
    @Override public void onBackPressed(){js("App.back();");}
    @Override public void onDestroy(){
        executor.shutdownNow();if(korean!=null)korean.close();if(latin!=null)latin.close();
        if(working!=null&&!working.isRecycled())working.recycle();
        if(web!=null){web.removeJavascriptInterface("Android");web.destroy();web=null;}
        if(database!=null)database.close();super.onDestroy();
    }
}
