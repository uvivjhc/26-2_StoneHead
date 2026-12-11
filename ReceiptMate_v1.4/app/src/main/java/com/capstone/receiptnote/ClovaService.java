package com.capstone.receiptnote;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * NAVER Cloud CLOVA OCR (Document OCR · Receipt) client + monthly usage counter.
 *
 * The usage counter is kept ON THIS DEVICE: CLOVA's OCR response does not report a remaining
 * quota, so the app counts its own successful calls per calendar month against a limit the user
 * sets (match it to the NCP plan / budget). Calls are reserved before the request and refunded
 * if the server never answered with HTTP 200, so the limit cannot be exceeded.
 */
final class ClovaService {
    static final int DEFAULT_MONTHLY_LIMIT=100;
    private static final int MAX_BODY=8*1024*1024;
    private final SharedPreferences prefs;

    ClovaService(Context context){prefs=context.getSharedPreferences("clova_settings",Context.MODE_PRIVATE);}

    private static String month(){return new SimpleDateFormat("yyyy-MM",Locale.KOREA).format(new Date());}
    private String usedKey(){return "used_"+month();}
    String invokeUrl(){return prefs.getString("invoke_url","");}
    boolean hasSecret(){return !prefs.getString("secret","").isEmpty();}
    boolean isConfigured(){return isValidUrl(invokeUrl());}
    private static boolean isValidUrl(String url){
        try{URL u=new URL(url);return "https".equalsIgnoreCase(u.getProtocol())&&u.getHost()!=null&&!u.getHost().isEmpty();}
        catch(Exception e){return false;}
    }
    synchronized int limit(){return prefs.getInt("monthly_limit",DEFAULT_MONTHLY_LIMIT);}
    synchronized int used(){return prefs.getInt(usedKey(),0);}
    synchronized int remaining(){return Math.max(0,limit()-used());}

    synchronized JSONObject status(){
        JSONObject o=new JSONObject();
        try{
            o.put("configured",isConfigured());o.put("hasSecret",hasSecret());o.put("invokeUrl",invokeUrl());
            o.put("limit",limit());o.put("used",used());o.put("remaining",remaining());o.put("month",month());
            o.put("autoSuggest",prefs.getBoolean("auto_suggest",true));
        }catch(Exception ignored){}
        return o;
    }

    /** {invokeUrl, secret?, clearSecret?, limit, usedThisMonth?, autoSuggest} */
    synchronized JSONObject save(String json){
        JSONObject out=new JSONObject();
        try{
            JSONObject in=new JSONObject(json);
            SharedPreferences.Editor e=prefs.edit();
            String url=in.optString("invokeUrl","").trim();
            if(!url.isEmpty()&&!isValidUrl(url))throw new IllegalArgumentException("CLOVA Invoke URL은 https:// 로 시작해야 합니다.");
            e.putString("invoke_url",url);
            String secret=in.optString("secret","").trim();
            if(in.optBoolean("clearSecret",false))e.remove("secret");
            else if(!secret.isEmpty()){
                if(secret.length()>512)throw new IllegalArgumentException("Secret Key 길이를 확인하세요.");
                e.putString("secret",SecureStore.encrypt(secret));
            }
            int limit=in.optInt("limit",limit());
            if(limit<0||limit>1000000)throw new IllegalArgumentException("월 한도는 0~1,000,000회로 입력하세요.");
            e.putInt("monthly_limit",limit);
            if(in.has("usedThisMonth")){
                int used=in.getInt("usedThisMonth");
                if(used<0||used>1000000)throw new IllegalArgumentException("사용 횟수를 확인하세요.");
                e.putInt(usedKey(),used);
            }
            e.putBoolean("auto_suggest",in.optBoolean("autoSuggest",true));
            e.apply();
            out.put("ok",true);out.put("status",status());
        }catch(Exception ex){try{out.put("ok",false);out.put("error",ex.getMessage());}catch(Exception ignored){}}
        return out;
    }

    /** Reserves one call. Returns false when the monthly limit is used up. */
    synchronized boolean reserve(){
        if(remaining()<=0)return false;
        prefs.edit().putInt(usedKey(),used()+1).apply();return true;
    }
    synchronized void refund(){prefs.edit().putInt(usedKey(),Math.max(0,used()-1)).apply();}

    static final class Response{final int code;final String body;Response(int c,String b){code=c;body=b;}}

    /** Blocking HTTPS call; run on a background thread. */
    Response recognize(byte[] jpeg)throws Exception{
        String url=invokeUrl();
        if(!isValidUrl(url))throw new IllegalStateException("CLOVA Invoke URL이 설정되지 않았습니다.");
        String stored=prefs.getString("secret","");
        String secret=stored.isEmpty()?"":SecureStore.decrypt(stored);
        JSONObject image=new JSONObject();
        image.put("format","jpg");image.put("name","receipt");
        image.put("data",Base64.encodeToString(jpeg,Base64.NO_WRAP));
        JSONObject body=new JSONObject();
        body.put("version","V2");body.put("requestId",UUID.randomUUID().toString());
        body.put("timestamp",System.currentTimeMillis());body.put("images",new JSONArray().put(image));
        byte[] payload=body.toString().getBytes(StandardCharsets.UTF_8);
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
        try{
            c.setConnectTimeout(15000);c.setReadTimeout(60000);c.setRequestMethod("POST");c.setDoOutput(true);
            c.setRequestProperty("Content-Type","application/json; charset=UTF-8");
            // Empty secret = a relay server that adds the key itself (recommended for distribution).
            if(!secret.isEmpty())c.setRequestProperty("X-OCR-SECRET",secret);
            c.setFixedLengthStreamingMode(payload.length);
            try(OutputStream out=c.getOutputStream()){out.write(payload);}
            int code=c.getResponseCode();
            InputStream in=code>=400?c.getErrorStream():c.getInputStream();
            return new Response(code,read(in));
        }finally{c.disconnect();}
    }
    private static String read(InputStream in)throws IOException{
        if(in==null)return "";
        try(InputStream s=in){
            ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[16384];int n;
            while((n=s.read(buf))>0){out.write(buf,0,n);if(out.size()>MAX_BODY)throw new IOException("CLOVA 응답이 너무 큽니다.");}
            return out.toString("UTF-8");
        }
    }
    /** Human readable Korean message for an error response. */
    static String errorMessage(Response r){
        String detail="";
        try{JSONObject o=new JSONObject(r.body);detail=o.optString("message",o.optString("code",""));}catch(Exception ignored){}
        String base;
        if(r.code==401||r.code==403)base="Secret Key 또는 Invoke URL을 확인하세요";
        else if(r.code==404)base="Invoke URL 경로를 확인하세요(영수증 특화 모델 URL)";
        else if(r.code==413)base="이미지가 너무 큽니다";
        else if(r.code==429)base="요청이 너무 많습니다. 잠시 후 다시 시도하세요";
        else if(r.code>=500)base="CLOVA 서버 오류입니다. 잠시 후 다시 시도하세요";
        else base="CLOVA 요청 실패";
        return base+" (HTTP "+r.code+(detail.isEmpty()?"":", "+detail)+")";
    }
}
