package com.capstone.receiptnote;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONObject;

/** SQLite v2 migration preserves all v1 records and backfills receipt_items. */
public final class ReceiptDatabase extends SQLiteOpenHelper {
    public ReceiptDatabase(Context context) { super(context, "receiptmate_private.db", null, 2); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, " +
                "merchant TEXT NOT NULL, spent_date TEXT NOT NULL, category TEXT NOT NULL, " +
                "total INTEGER NOT NULL, items_json TEXT NOT NULL DEFAULT '[]', raw_text TEXT NOT NULL DEFAULT '', " +
                "created_at TEXT NOT NULL DEFAULT (datetime('now')))");
        db.execSQL("CREATE INDEX index_expenses_date ON expenses(spent_date)");
        createItems(db);
    }

    private void createItems(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS receipt_items (" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_id INTEGER NOT NULL, row_index INTEGER NOT NULL, " +
                "name TEXT NOT NULL, qty INTEGER NOT NULL, unit_price INTEGER NOT NULL, " +
                "amount INTEGER NOT NULL, source TEXT NOT NULL, needs_review INTEGER NOT NULL DEFAULT 0, " +
                "FOREIGN KEY(receipt_id) REFERENCES expenses(id) ON DELETE CASCADE)");
        db.execSQL("CREATE INDEX IF NOT EXISTS receipt_items_receipt_idx ON receipt_items(receipt_id,row_index)");
    }

    @Override public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        db.setForeignKeyConstraintsEnabled(true);
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) {
            createItems(db);
            try (Cursor c=db.rawQuery("SELECT id,items_json FROM expenses",null)) {
                while(c.moveToNext()) {
                    try { saveItems(db,c.getLong(0),validateItems(new JSONArray(c.getString(1)))); }
                    catch(Exception ignored) { /* keep legacy JSON even if it cannot migrate */ }
                }
            }
        }
    }

    private JSONArray validateItems(JSONArray items) throws Exception {
        JSONArray normalized=new JSONArray();
        if(items==null)return normalized;
        if(items.length()>100)throw new IllegalArgumentException("영수증당 최대 100개 품목을 저장할 수 있습니다.");
        for(int i=0;i<items.length();i++) {
            JSONObject a=items.optJSONObject(i);
            if(a==null)throw new IllegalArgumentException("구매상품 데이터 형식이 올바르지 않습니다.");
            String name=a.optString("name","").trim();
            int qty=a.optInt("qty",0);
            long unit=a.optLong("unitPrice",0),amount=a.optLong("price",-1);
            if(name.length()<1||name.length()>120||qty<1||qty>99||unit<0||unit>1000000000L||
                    amount<0||amount>1000000000L)throw new IllegalArgumentException("상품명·수량·단가·금액을 확인하세요.");
            JSONObject item=new JSONObject();
            item.put("name",name);item.put("qty",qty);item.put("unitPrice",unit);
            item.put("price",amount);String src=a.optString("source");item.put("source","ocr".equals(src)||"clova".equals(src)?src:"manual");
            item.put("needsReview",a.optBoolean("needsReview",false));
            normalized.put(item);
        }
        return normalized;
    }

    private void saveItems(SQLiteDatabase db,long receiptId,JSONArray normalized) throws Exception {
        for(int i=0;i<normalized.length();i++) {
            JSONObject a=normalized.getJSONObject(i);
            ContentValues cv=new ContentValues();
            cv.put("receipt_id",receiptId);cv.put("row_index",i);
            cv.put("name",a.getString("name"));cv.put("qty",a.getInt("qty"));
            cv.put("unit_price",a.getLong("unitPrice"));cv.put("amount",a.getLong("price"));
            cv.put("source",a.getString("source"));cv.put("needs_review",a.optBoolean("needsReview")?1:0);
            db.insertOrThrow("receipt_items",null,cv);
        }
    }

    public synchronized String saveRecord(String json) {
        JSONObject out=new JSONObject();
        try {
            JSONObject input=new JSONObject(json);
            String merchant=input.optString("merchant","").trim();
            String date=input.optString("date","").trim();
            String category=input.optString("category","기타").trim();
            long total=input.getLong("total");
            if(merchant.isEmpty()||merchant.length()>120)throw new IllegalArgumentException("상호명은 1~120자로 입력해 주세요.");
            if(!date.matches("\\d{4}-\\d{2}-\\d{2}"))throw new IllegalArgumentException("결제일 날짜 형식이 잘못되었습니다.");
            if(total<=0||total>100000000000L)throw new IllegalArgumentException("금액은 1원 이상으로 입력해 주세요.");
            if(category.isEmpty()||category.length()>30)category="기타";
            JSONArray items=validateItems(input.optJSONArray("items"));
            String raw=input.optString("raw","");
            // Do not persist obvious card/approval numbers from raw OCR logs.
            raw=raw.replaceAll("(?m)^.*(?:카드번호|승인번호|카드No|회원번호).*$","[민감정보 제외]");
            if(raw.length()>30000)raw=raw.substring(0,30000);
            ContentValues cv=new ContentValues();
            cv.put("merchant",merchant);cv.put("spent_date",date);cv.put("category",category);
            cv.put("total",total);cv.put("items_json",items.toString());cv.put("raw_text",raw);
            SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
            long id;
            try {
                id=input.optLong("id",0);
                if(id>0) {
                    int count=db.update("expenses",cv,"id=?",new String[]{String.valueOf(id)});
                    if(count!=1)throw new IllegalArgumentException("수정할 가계부 기록을 찾지 못했습니다.");
                    db.delete("receipt_items","receipt_id=?",new String[]{String.valueOf(id)});
                } else id=db.insertOrThrow("expenses",null,cv);
                saveItems(db,id,items);
                db.setTransactionSuccessful();
            } finally {db.endTransaction();}
            out.put("ok",true);out.put("id",id);out.put("itemCount",items.length());
        } catch(Exception e) {
            try {out.put("ok",false);out.put("error",e.getMessage()==null?"저장 실패":e.getMessage());}
            catch(Exception ignored) {}
        }
        return out.toString();
    }

    public synchronized String getRecords() {
        JSONArray all=new JSONArray();
        SQLiteDatabase db=getReadableDatabase();
        try(Cursor c=db.rawQuery("SELECT id,merchant,spent_date,category,total,items_json,raw_text,created_at FROM expenses ORDER BY spent_date DESC,id DESC",null)) {
            while(c.moveToNext()) {
                JSONObject a=new JSONObject();long id=c.getLong(0);
                a.put("id",id);a.put("merchant",c.getString(1));a.put("date",c.getString(2));
                a.put("category",c.getString(3));a.put("total",c.getLong(4));
                JSONArray items=new JSONArray();
                try(Cursor itemCursor=db.rawQuery("SELECT name,qty,unit_price,amount,source,needs_review FROM receipt_items WHERE receipt_id=? ORDER BY row_index",new String[]{String.valueOf(id)})) {
                    while(itemCursor.moveToNext()) {
                        JSONObject x=new JSONObject();x.put("name",itemCursor.getString(0));x.put("qty",itemCursor.getInt(1));
                        x.put("unitPrice",itemCursor.getLong(2));x.put("price",itemCursor.getLong(3));
                        x.put("source",itemCursor.getString(4));x.put("needsReview",itemCursor.getInt(5)!=0);items.put(x);
                    }
                }
                if(items.length()==0) {try {items=new JSONArray(c.getString(5));}catch(Exception ignored){}}
                a.put("items",items);a.put("raw",c.getString(6));a.put("createdAt",c.getString(7));all.put(a);
            }
        } catch(Exception ignored) {}
        return all.toString();
    }

    public synchronized boolean deleteRecord(long id) {
        return id>0&&getWritableDatabase().delete("expenses","id=?",new String[]{String.valueOf(id)})==1;
    }
}
