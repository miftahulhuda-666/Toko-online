require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const path = require("path");

const required = ["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","JWT_SECRET","ADMIN_EMAIL","ADMIN_PASSWORD"];
for (const key of required) if (!process.env[key]) throw new Error("Environment variable belum diisi: " + key);

const app = express();
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const PORT = process.env.PORT || 3000;
const BUCKET = "toko-media";
const cookieOptions = {
  httpOnly: true, secure: process.env.COOKIE_SECURE === "true",
  sameSite: "strict", path: "/", maxAge: 8 * 60 * 60 * 1000
};

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));
app.use("/api/admin", rateLimit({ windowMs: 15*60*1000, limit: 100 }));
app.use("/api/admin/login", rateLimit({ windowMs: 15*60*1000, limit: 8 }));

const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 3*1024*1024, files: 1 },
  fileFilter: (req,file,cb) => {
    if (/^image\/(jpeg|png|webp)$/.test(file.mimetype)) cb(null,true);
    else cb(new Error("Foto harus JPG, PNG, atau WEBP"));
  }
});

function asyncRoute(fn) { return (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next); }
function auth(req,res,next) {
  const token = req.cookies.admin_token;
  if (!token) return res.status(401).json({error:"Silakan login sebagai admin"});
  try { req.admin = jwt.verify(token,process.env.JWT_SECRET); next(); }
  catch { res.clearCookie("admin_token",cookieOptions); return res.status(401).json({error:"Sesi berakhir"}); }
}
function cleanText(v,max=500) { return String(v ?? "").trim().slice(0,max); }
function validPhone(v) { return /^[0-9+\- ]{8,20}$/.test(v); }

async function ensureAdmin() {
  const email = process.env.ADMIN_EMAIL.toLowerCase();
  const {data,error} = await supabase.from("admins").select("id").eq("email",email).maybeSingle();
  if (error) throw error;
  if (!data) {
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD,12);
    const result = await supabase.from("admins").insert({
      name: process.env.ADMIN_NAME || "Administrator", email, password_hash: hash
    });
    if (result.error) throw result.error;
    console.log("Admin awal dibuat dari environment.");
  }
}

app.get("/api/store", asyncRoute(async(req,res)=>{
  const [{data:products,error:e1},{data:news,error:e2},{data:gallery,error:e3}] = await Promise.all([
    supabase.from("products").select("id,name,description,price,stock,image_url").eq("active",true).order("created_at",{ascending:false}),
    supabase.from("news").select("id,title,body,image_url,created_at").eq("published",true).order("created_at",{ascending:false}).limit(20),
    supabase.from("gallery").select("id,title,image_url,created_at").order("created_at",{ascending:false}).limit(40)
  ]);
  if(e1||e2||e3) throw (e1||e2||e3);
  res.json({products,news,gallery,store:{
    name:process.env.STORE_NAME || "Toko Online Murung Raya",
    whatsapp:process.env.STORE_WHATSAPP || "",
    bankName:process.env.BANK_NAME || "",
    bankAccount:process.env.BANK_ACCOUNT || "",
    bankHolder:process.env.BANK_HOLDER || "",
    qrisImage:process.env.QRIS_IMAGE_URL || ""
  }});
}));

app.post("/api/orders", asyncRoute(async(req,res)=>{
  const name=cleanText(req.body.name,100), phone=cleanText(req.body.phone,20);
  const address=cleanText(req.body.address,1000), notes=cleanText(req.body.notes,500);
  const method=req.body.payment_method;
  const items=Array.isArray(req.body.items) ? req.body.items.slice(0,30) : [];
  if(!name || !validPhone(phone) || !address) return res.status(400).json({error:"Nama, nomor HP, dan alamat wajib diisi"});
  if(!["TRANSFER","QRIS","COD"].includes(method)) return res.status(400).json({error:"Metode pembayaran tidak valid"});
  const safeItems=items.map(x=>({product_id:String(x.product_id),quantity:Number(x.quantity)}));
  if(safeItems.some(x=>!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>50)) return res.status(400).json({error:"Jumlah produk tidak valid"});
  const {data,error}=await supabase.rpc("place_order",{
    p_customer_name:name,p_phone:phone,p_address:address,p_payment_method:method,
    p_shipping_cost:0,p_notes:notes,p_items:safeItems
  });
  if(error) return res.status(400).json({error:error.message});
  res.status(201).json({message:"Pesanan berhasil dibuat",order:data, paymentInstructions:{
    bankName:process.env.BANK_NAME || "", bankAccount:process.env.BANK_ACCOUNT || "",
    bankHolder:process.env.BANK_HOLDER || "", qrisImage:process.env.QRIS_IMAGE_URL || ""
  }});
}));

app.post("/api/orders/:code/proof",
  rateLimit({ windowMs: 15*60*1000, limit: 5 }),
  upload.single("proof"), asyncRoute(async(req,res)=>{
  if(!req.file) return res.status(400).json({error:"Pilih bukti transfer"});
  const {data:order,error:e}=await supabase.from("orders").select("id,payment_method,payment_status").eq("order_code",req.params.code).maybeSingle();
  if(e||!order) return res.status(404).json({error:"Pesanan tidak ditemukan"});
  if(!["TRANSFER","QRIS"].includes(order.payment_method)) return res.status(400).json({error:"Pesanan COD tidak memerlukan bukti transfer"});
  const ext=req.file.mimetype.split("/")[1].replace("jpeg","jpg");
  const key=`proof/${order.id}-${crypto.randomUUID()}.${ext}`;
  const {error}=await supabase.storage.from(BUCKET).upload(key,req.file.buffer,{contentType:req.file.mimetype,upsert:false});
  if(error) throw error;
  const {data:pub}=supabase.storage.from(BUCKET).getPublicUrl(key);
  const upd=await supabase.from("orders").update({proof_url:pub.publicUrl}).eq("id",order.id);
  if(upd.error) throw upd.error;
  res.json({message:"Bukti pembayaran terkirim. Menunggu verifikasi admin."});
}));

app.post("/api/admin/login", asyncRoute(async(req,res)=>{
  const email=cleanText(req.body.email,150).toLowerCase();
  const password=String(req.body.password||"");
  const {data:admin,error}=await supabase.from("admins").select("*").eq("email",email).maybeSingle();
  if(error) throw error;
  if(!admin || !(await bcrypt.compare(password,admin.password_hash))) return res.status(401).json({error:"Email atau password salah"});
  const token=jwt.sign({id:admin.id,email:admin.email,name:admin.name},process.env.JWT_SECRET,{expiresIn:"8h"});
  res.cookie("admin_token",token,cookieOptions);
  res.json({name:admin.name});
}));
app.post("/api/admin/logout",(req,res)=>{res.clearCookie("admin_token",cookieOptions);res.json({message:"Logout berhasil"});});
app.get("/api/admin/me",auth,(req,res)=>res.json({admin:req.admin}));

app.get("/api/admin/orders",auth,asyncRoute(async(req,res)=>{
  const {data,error}=await supabase.from("orders").select("*,order_items(*)").order("created_at",{ascending:false}).limit(500);
  if(error) throw error; res.json(data);
}));
app.patch("/api/admin/orders/:id",auth,asyncRoute(async(req,res)=>{
  const allowedStatus=["NEW","CONFIRMED","PROCESSING","SHIPPED","COMPLETED","CANCELLED"];
  const allowedPay=["PENDING","PAID","REJECTED"];
  const patch={};
  if(allowedStatus.includes(req.body.order_status)) patch.order_status=req.body.order_status;
  if(allowedPay.includes(req.body.payment_status)) patch.payment_status=req.body.payment_status;
  if(!Object.keys(patch).length) return res.status(400).json({error:"Status tidak valid"});
  const {data,error}=await supabase.from("orders").update(patch).eq("id",req.params.id).select().single();
  if(error) throw error; res.json(data);
}));

app.get("/api/admin/products",auth,asyncRoute(async(req,res)=>{
  const {data,error}=await supabase.from("products").select("*").order("created_at",{ascending:false});
  if(error) throw error; res.json(data);
}));
app.post("/api/admin/products",auth,upload.single("image"),asyncRoute(async(req,res)=>{
  const name=cleanText(req.body.name,150),description=cleanText(req.body.description,2000);
  const price=Number(req.body.price),stock=Number(req.body.stock);
  if(!name||!Number.isSafeInteger(price)||price<0||!Number.isInteger(stock)||stock<0) return res.status(400).json({error:"Data produk tidak valid"});
  let image_url="";
  if(req.file) image_url=await saveImage(req.file,"products");
  const {data,error}=await supabase.from("products").insert({name,description,price,stock,image_url}).select().single();
  if(error) throw error; res.status(201).json(data);
}));
app.delete("/api/admin/products/:id",auth,asyncRoute(async(req,res)=>{
  const {error}=await supabase.from("products").update({active:false}).eq("id",req.params.id);
  if(error) throw error; res.json({message:"Produk dinonaktifkan"});
}));

async function saveImage(file,folder) {
  const ext=file.mimetype.split("/")[1].replace("jpeg","jpg");
  const key=`${folder}/${crypto.randomUUID()}.${ext}`;
  const {error}=await supabase.storage.from(BUCKET).upload(key,file.buffer,{contentType:file.mimetype,upsert:false});
  if(error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(key).data.publicUrl;
}
app.post("/api/admin/news",auth,upload.single("image"),asyncRoute(async(req,res)=>{
  const title=cleanText(req.body.title,200),body=cleanText(req.body.body,5000);
  if(!title||!body) return res.status(400).json({error:"Judul dan isi berita wajib diisi"});
  const image_url=req.file?await saveImage(req.file,"news"):"";
  const {data,error}=await supabase.from("news").insert({title,body,image_url}).select().single();
  if(error) throw error; res.status(201).json(data);
}));
app.delete("/api/admin/news/:id",auth,asyncRoute(async(req,res)=>{
  const {error}=await supabase.from("news").delete().eq("id",req.params.id);
  if(error) throw error; res.json({message:"Berita dihapus"});
}));
app.post("/api/admin/gallery",auth,upload.array("images",12),asyncRoute(async(req,res)=>{
  if(!req.files?.length) return res.status(400).json({error:"Pilih foto"});
  const rows=[];
  for(const file of req.files) rows.push({title:cleanText(req.body.title,150),image_url:await saveImage(file,"gallery")});
  const {data,error}=await supabase.from("gallery").insert(rows).select();
  if(error) throw error; res.status(201).json(data);
}));
app.delete("/api/admin/gallery/:id",auth,asyncRoute(async(req,res)=>{
  const {error}=await supabase.from("gallery").delete().eq("id",req.params.id);
  if(error) throw error; res.json({message:"Foto dihapus"});
}));
app.get("/api/admin/report",auth,asyncRoute(async(req,res)=>{
  const from=req.query.from, to=req.query.to;
  let query=supabase.from("orders").select("id,order_code,total,payment_status,order_status,created_at");
  if(from) query=query.gte("created_at",from+"T00:00:00");
  if(to) query=query.lte("created_at",to+"T23:59:59");
  const {data,error}=await query.order("created_at",{ascending:false}).limit(2000);
  if(error) throw error;
  const paid=data.filter(x=>x.payment_status==="PAID" && x.order_status!=="CANCELLED");
  res.json({orders:data,totalOrders:data.length,paidOrders:paid.length,revenue:paid.reduce((s,x)=>s+Number(x.total),0)});
}));

app.get("/api/admin/receipt/:id",auth,asyncRoute(async(req,res)=>{
  const {data,error}=await supabase.from("orders").select("*,order_items(*)").eq("id",req.params.id).single();
  if(error) throw error; res.json(data);
}));

app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.use((err,req,res,next)=>{
  console.error(err);
  res.status(500).json({error:err.message || "Terjadi kesalahan server"});
});

ensureAdmin().then(()=>app.listen(PORT,()=>console.log(`Toko berjalan pada port ${PORT}`)))
  .catch(err=>{console.error("Gagal menyiapkan admin:",err);process.exit(1);});
