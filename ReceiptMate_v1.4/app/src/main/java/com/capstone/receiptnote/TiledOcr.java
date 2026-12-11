package com.capstone.receiptnote;

import android.graphics.Bitmap;
import android.graphics.Rect;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognizer;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Enlarged strip OCR for long receipts.
 *
 * ML Kit's input guideline asks for roughly 24px per Korean character. A long receipt
 * squeezed into one image often has 12–18px characters, which is the main source of
 * Hangul errors (받침 lost, ㅁ/ㅇ confusion). This class cuts the receipt into overlapping
 * horizontal strips, enlarges each strip so the text line height reaches TARGET_LINE_PX,
 * runs ML Kit on every strip and maps the boxes back to the full-image coordinates.
 *
 * Must be called from a background thread (uses Tasks.await).
 */
final class TiledOcr {
    static final float TARGET_LINE_PX=30f;
    private static final float MAX_SCALE=3f;
    private static final int MAX_SCALED_WIDTH=2200;
    private static final int MAX_STRIPS=24;
    private TiledOcr(){}

    /** Median text line height of an OCR result, in its image pixels (0 when nothing was found). */
    static float medianLineHeight(Text text){
        List<Integer> h=new ArrayList<>();
        if(text!=null)for(Text.TextBlock b:text.getTextBlocks())for(Text.Line l:b.getLines()){
            Rect r=l.getBoundingBox();if(r!=null&&r.height()>2)h.add(r.height());
        }
        if(h.isEmpty())return 0;Collections.sort(h);return h.get(h.size()/2);
    }

    /** Converts one full-image ML Kit result to the JSON element list used by receipt-parser.js. */
    static JSONArray elements(Text t){return collect(t,0,1f,Integer.MIN_VALUE,Integer.MAX_VALUE,new StringBuilder());}

    /**
     * @param lineHeight median line height measured on the same image (0 = unknown)
     * @param progress   optional callback (strip index, strip count)
     * @return {text, elements, scale, strips}
     */
    static JSONObject run(TextRecognizer recognizer,Bitmap source,float lineHeight,Progress progress)throws Exception{
        int width=source.getWidth(),height=source.getHeight();
        float scale=lineHeight>0?TARGET_LINE_PX/lineHeight:1200f/width;
        scale=Math.max(1f,Math.min(MAX_SCALE,Math.min(scale,MAX_SCALED_WIDTH/(float)width)));
        // Strip is a bit taller than wide (in source pixels), so each recognizer call sees a
        // normally proportioned page instead of a 1:5 ribbon.
        int stripH=Math.max(200,Math.round(width*1.3f));
        int overlap=Math.min(stripH/3,Math.max(Math.round((lineHeight>0?lineHeight:20)*3f),stripH/8));
        if((height-overlap)/(float)(stripH-overlap)>MAX_STRIPS)stripH=(int)Math.ceil((height-overlap)/(float)MAX_STRIPS)+overlap;
        JSONArray all=new JSONArray();StringBuilder text=new StringBuilder();int strips=0;
        int total=Math.max(1,(int)Math.ceil(Math.max(0,height-overlap)/(float)(stripH-overlap)));
        for(int top=0;top<height;top+=stripH-overlap){
            int bottom=Math.min(height,top+stripH);
            if(progress!=null)progress.onStrip(strips,total);
            // Each strip "owns" the middle of its overlap, so a line is kept exactly once and
            // never from the strip where it is cut at the border.
            int ownTop=top==0?Integer.MIN_VALUE:top+overlap/2;
            int ownBottom=bottom>=height?Integer.MAX_VALUE:bottom-overlap/2;
            Bitmap crop=Bitmap.createBitmap(source,0,top,width,bottom-top);
            Bitmap scaled=scale>1.01f?Bitmap.createScaledBitmap(crop,Math.round(width*scale),Math.round((bottom-top)*scale),true):crop;
            try{
                Text result=Tasks.await(recognizer.process(InputImage.fromBitmap(scaled,0)));
                JSONArray part=collect(result,top,scale,ownTop,ownBottom,text);
                for(int i=0;i<part.length();i++)all.put(part.get(i));
            }finally{
                if(scaled!=crop&&!scaled.isRecycled())scaled.recycle();
                if(crop!=source&&!crop.isRecycled())crop.recycle();
            }
            strips++;
            if(bottom>=height)break;
        }
        JSONObject out=new JSONObject();
        out.put("text",text.toString().trim());out.put("elements",all);out.put("scale",scale);out.put("strips",strips);
        return out;
    }

    private static JSONArray collect(Text t,int offsetY,float scale,int ownTop,int ownBottom,StringBuilder text){
        JSONArray out=new JSONArray();if(t==null)return out;
        for(Text.TextBlock block:t.getTextBlocks())for(Text.Line line:block.getLines()){
            Rect lr=line.getBoundingBox();if(lr==null)continue;
            float centerY=offsetY+lr.exactCenterY()/scale;
            if(centerY<ownTop||centerY>=ownBottom)continue;
            text.append(line.getText()).append('\n');
            if(line.getElements().isEmpty())add(out,line.getText(),lr,offsetY,scale,line.getAngle(),line.getConfidence());
            else for(Text.Element e:line.getElements())add(out,e.getText(),e.getBoundingBox(),offsetY,scale,line.getAngle(),e.getConfidence());
        }
        return out;
    }
    private static void add(JSONArray out,String s,Rect r,int offsetY,float scale,float angle,float confidence){
        if(r==null||s==null||s.trim().isEmpty())return;
        try{
            JSONObject o=new JSONObject();o.put("text",s);
            o.put("x",Math.round(r.left/scale));o.put("y",Math.round(offsetY+r.top/scale));
            o.put("w",Math.max(1,Math.round(r.width()/scale)));o.put("h",Math.max(1,Math.round(r.height()/scale)));
            o.put("angle",angle);o.put("confidence",confidence);out.put(o);
        }catch(Exception ignored){}
    }
    interface Progress{void onStrip(int index,int total);}
}
