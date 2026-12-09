package com.capstone.receiptnote;

import android.graphics.Bitmap;
import android.util.Log;
import org.opencv.android.OpenCVLoader;
import org.opencv.android.Utils;
import org.opencv.core.Core;
import org.opencv.core.Mat;
import org.opencv.core.MatOfPoint;
import org.opencv.core.MatOfPoint2f;
import org.opencv.core.Point;
import org.opencv.core.Size;
import org.opencv.imgproc.CLAHE;
import org.opencv.imgproc.Imgproc;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Optional OpenCV v4 enhancement. On failure the unmodified image is kept. */
public final class ReceiptImageEnhancer {
    private static Boolean ready;
    private ReceiptImageEnhancer(){}
    private static synchronized boolean available(){
        if(ready==null)try{ready=OpenCVLoader.initLocal();}
        catch(RuntimeException | LinkageError e){ready=false;Log.w("ReceiptMate","OpenCV native library is unavailable",e);}
        return ready;
    }
    public static Bitmap clahe(Bitmap input){
        if(!available())return input;
        Mat rgba=new Mat(),gray=new Mat(),dst=new Mat(),out=new Mat();CLAHE c=null;
        try{
            Utils.bitmapToMat(input,rgba);Imgproc.cvtColor(rgba,gray,Imgproc.COLOR_RGBA2GRAY);
            c=Imgproc.createCLAHE(2.0,new Size(8,8));c.apply(gray,dst);
            Imgproc.cvtColor(dst,out,Imgproc.COLOR_GRAY2RGBA);
            Bitmap result=Bitmap.createBitmap(input.getWidth(),input.getHeight(),Bitmap.Config.ARGB_8888);Utils.matToBitmap(out,result);return result;
        }catch(RuntimeException | LinkageError | OutOfMemoryError e){Log.w("ReceiptMate","CLAHE failed",e);return input;}
        finally{if(c!=null)c.collectGarbage();rgba.release();gray.release();dst.release();out.release();}
    }
    /** Detect dominant paper quadrilateral. False positives are conservatively rejected. */
    public static Bitmap autoFlatten(Bitmap input){
        if(!available())return input;
        Mat rgba=new Mat(),gray=new Mat(),blur=new Mat(),edge=new Mat(),morph=new Mat(),hierarchy=new Mat(),kernel=null;
        Bitmap small=input;boolean temporary=false;
        try{
            double ratio=Math.min(1.0,1100.0/Math.max(input.getWidth(),input.getHeight()));
            if(ratio<1){small=Bitmap.createScaledBitmap(input,Math.max(1,(int)(input.getWidth()*ratio)),Math.max(1,(int)(input.getHeight()*ratio)),true);temporary=true;}
            Utils.bitmapToMat(small,rgba);Imgproc.cvtColor(rgba,gray,Imgproc.COLOR_RGBA2GRAY);
            Imgproc.GaussianBlur(gray,blur,new Size(5,5),0);Imgproc.Canny(blur,edge,40,130);
            kernel=Imgproc.getStructuringElement(Imgproc.MORPH_RECT,new Size(5,5));
            Imgproc.morphologyEx(edge,morph,Imgproc.MORPH_CLOSE,kernel);
            List<MatOfPoint> contours=new ArrayList<>();Imgproc.findContours(morph,contours,hierarchy,Imgproc.RETR_LIST,Imgproc.CHAIN_APPROX_SIMPLE);
            Point[] best=null;double areaLimit=small.getWidth()*(double)small.getHeight()*.26;
            for(MatOfPoint contour:contours){
                MatOfPoint2f poly=new MatOfPoint2f(contour.toArray());MatOfPoint2f approx=new MatOfPoint2f();
                try{
                    Imgproc.approxPolyDP(poly,approx,Math.max(5,Imgproc.arcLength(poly,true)*.025),true);
                    Point[] points=approx.toArray();double area=Math.abs(Imgproc.contourArea(approx));
                    if(points.length!=4||area<=areaLimit||area>=small.getWidth()*(double)small.getHeight()*.988)continue;
                    MatOfPoint candidate=new MatOfPoint(points);
                    try{
                        if(!Imgproc.isContourConvex(candidate))continue;
                        Point[] ordered=sortCorners(points);
                        if(ordered!=null){best=ordered;areaLimit=area;}
                    }finally{candidate.release();}
                }finally{poly.release();approx.release();contour.release();}
            }
            if(best==null)return input;
            Point[] scaled=new Point[4];for(int i=0;i<4;i++)scaled[i]=new Point(best[i].x/ratio,best[i].y/ratio);
            return warp(input,scaled);
        }catch(RuntimeException | LinkageError | OutOfMemoryError e){Log.w("ReceiptMate","Automatic paper detection failed",e);return input;}
        finally{rgba.release();gray.release();blur.release();edge.release();morph.release();hierarchy.release();if(kernel!=null)kernel.release();if(temporary)small.recycle();}
    }
    private static Point[] sortCorners(Point[] points){
        Point[] sorted=points.clone();Arrays.sort(sorted,(a,b)->Double.compare(a.y,b.y));
        Point[] top={sorted[0],sorted[1]},bottom={sorted[2],sorted[3]};Arrays.sort(top,(a,b)->Double.compare(a.x,b.x));Arrays.sort(bottom,(a,b)->Double.compare(a.x,b.x));
        Point[] q={top[0],top[1],bottom[1],bottom[0]};
        double cross=0;
        for(int i=0;i<4;i++){
            Point a=q[i],b=q[(i+1)%4],c=q[(i+2)%4];
            double z=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
            if(Math.abs(z)<3||cross!=0&&Math.signum(z)!=cross)return null;
            cross=Math.signum(z);
        }
        return q;
    }
    private static Bitmap warp(Bitmap input,Point[] p){
        int width=(int)Math.max(Math.hypot(p[1].x-p[0].x,p[1].y-p[0].y),Math.hypot(p[2].x-p[3].x,p[2].y-p[3].y));
        int height=(int)Math.max(Math.hypot(p[3].x-p[0].x,p[3].y-p[0].y),Math.hypot(p[2].x-p[1].x,p[2].y-p[1].y));
        if(width<60||height<90)return input;
        double ratio=Math.min(1,3200.0/Math.max(width,height));width=Math.max(40,(int)(width*ratio));height=Math.max(40,(int)(height*ratio));
        Mat src=new Mat(),dst=new Mat(),transform=null;
        MatOfPoint2f from=new MatOfPoint2f(p),to=new MatOfPoint2f(new Point(0,0),new Point(width-1,0),new Point(width-1,height-1),new Point(0,height-1));
        try{
            Utils.bitmapToMat(input,src);transform=Imgproc.getPerspectiveTransform(from,to);
            Imgproc.warpPerspective(src,dst,transform,new Size(width,height),Imgproc.INTER_LINEAR,Core.BORDER_REPLICATE);
            Bitmap result=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888);Utils.matToBitmap(dst,result);return result;
        }finally{src.release();dst.release();from.release();to.release();if(transform!=null)transform.release();}
    }
}
