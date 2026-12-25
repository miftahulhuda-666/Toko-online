let store={},products=[],cart=[];
const rupiah=n=>"Rp"+Number(n).toLocaleString("id-ID");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function load(){
 const r=await fetch("/api/store");store=await r.json();products=store.products||[];
 document.getElementById("storeName").textContent=store.store.name;
 document.getElementById("products").innerHTML=products.map(p=>`<div class="card">${p.image_url?`<img src="${esc(p.image_url)}">`:""}<h3>${esc(p.name)}</h3><p>${esc(p.description)}</p><b>${rupiah(p.price)}</b><p class="muted">Stok: ${p.stock}</p><button ${p.stock<1?"disabled":""} onclick="addCart('${p.id}')">Tambah</button></div>`).join("")||"Belum ada produk.";
 document.getElementById("gallery").innerHTML=(store.gallery||[]).map(g=>`<div class="card"><img src="${esc(g.image_url)}" alt="${esc(g.title)}"></div>`).join("")||"Belum ada foto.";
 document.getElementById("news").innerHTML=(store.news||[]).map(n=>`<article><h3>${esc(n.title)}</h3>${n.image_url?`<img src="${esc(n.image_url)}">`:""}<p>${esc(n.body)}</p><small>${new Date(n.created_at).toLocaleDateString("id-ID")}</small></article>`).join("")||"Belum ada berita.";
}
function addCart(id){let p=products.find(x=>x.id===id);if(!p)return;let x=cart.find(x=>x.id===id);if(x)x.qty++;else cart.push({id:p.id,name:p.name,price:p.price,qty:1});drawCart();}
function drawCart(){document.getElementById("cartItems").innerHTML=cart.map(x=>`<div class="row"><span>${esc(x.name)} × ${x.qty}</span><span>${rupiah(x.price*x.qty)} <button class="danger" onclick="removeCart('${x.id}')">−</button></span></div>`).join("")||"Keranjang masih kosong.";document.getElementById("cartTotal").textContent="Total: "+rupiah(cart.reduce((s,x)=>s+x.price*x.qty,0));}
function removeCart(id){let x=cart.find(x=>x.id===id);if(x){x.qty--;if(x.qty<=0)cart=cart.filter(y=>y.id!==id)}drawCart();}
document.getElementById("checkoutForm").addEventListener("submit",async e=>{
 e.preventDefault();if(!cart.length)return alert("Keranjang masih kosong");
 const f=new FormData(e.target),body={name:f.get("name"),phone:f.get("phone"),address:f.get("address"),payment_method:f.get("payment_method"),notes:f.get("notes"),items:cart.map(x=>({product_id:x.id,quantity:x.qty}))};
 const btn=e.target.querySelector("button");btn.disabled=true;
 try{const r=await fetch("/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error);
 let info=d.paymentInstructions;let html=`<div class="notice"><h3>Pesanan berhasil dibuat!</h3><b>Kode pesanan: ${esc(d.order.order_code)}</b><p>Total: ${rupiah(d.order.total)}</p>`;
 if(body.payment_method==="TRANSFER")html+=`<p>Transfer ke ${esc(info.bankName)} ${esc(info.bankAccount)} a.n. ${esc(info.bankHolder)}. Kirim bukti transfer melalui WhatsApp toko.</p>`;
 if(body.payment_method==="QRIS")html+=info.qrisImage?`<p>Silakan scan QRIS berikut:</p><img style="max-width:220px" src="${esc(info.qrisImage)}">`:"<p>QRIS toko belum diatur. Hubungi admin.</p>";
 if(body.payment_method==="COD")html+="<p>Pesanan menggunakan COD. Siapkan pembayaran saat barang diterima.</p>";
 if(["TRANSFER","QRIS"].includes(body.payment_method))html+=`<form id="proofForm"><label>Upload bukti pembayaran (JPG/PNG/WEBP, maks. 3 MB)<input type="file" name="proof" accept="image/jpeg,image/png,image/webp" required></label><button>UNGGAH BUKTI PEMBAYARAN</button></form>`;
 html+=`<p>Simpan kode pesanan ini: <b>${esc(d.order.order_code)}</b></p></div>`;
 document.getElementById("orderResult").innerHTML=html;
 const proofForm=document.getElementById("proofForm");
 if(proofForm) proofForm.addEventListener("submit",async ev=>{
   ev.preventDefault();const fd=new FormData(proofForm);
   try{const pr=await fetch("/api/orders/"+encodeURIComponent(d.order.order_code)+"/proof",{method:"POST",body:fd});const pd=await pr.json();if(!pr.ok)throw Error(pd.error);proofForm.innerHTML="<p>Bukti berhasil dikirim. Menunggu verifikasi admin.</p>";}
   catch(err){alert(err.message);}
 });
 cart=[];drawCart();e.target.reset();await load();
 }catch(err){alert(err.message)}finally{btn.disabled=false}
});
load();drawCart();