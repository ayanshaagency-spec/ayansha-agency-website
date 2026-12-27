import { createClient } from "https://esm.sh/@supabase/supabase-js@2.90.1";
const SUPABASE_URL="https://jylhgefjhexqtwdlxlqt.supabase.co";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_dNkHtx40HUnWL86Z8N4CZQ_opwt7cB0";
const supabase=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);
let activeTenant=null, currentMembership=null, currentUser=null, isPlatformAdmin=false, workspaceMembers=[];
const say=(id,msg,error=false)=>{const el=$(id);if(el){el.textContent=msg;el.classList.toggle("error",error)}};
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=value=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(Number(value||0));
function showLogin(){ $("auth-panel").classList.remove("hidden");$("dashboard").classList.add("hidden");}
function showDashboard(){ $("auth-panel").classList.add("hidden");$("dashboard").classList.remove("hidden");}
async function loadWorkspace(){
 const {data:members,error}=await supabase.from("bh_memberships").select("id,tenant_id,role,status,bh_tenants(id,name,slug,status,brand_name,logo_url,primary_color)").eq("user_id",currentUser.id).eq("status","active");
 if(error) throw error;
 workspaceMembers=(members||[]).filter(m=>m.bh_tenants&&!["suspended","closed"].includes(m.bh_tenants.status));
 if(!workspaceMembers.length) throw new Error("No active business workspace is assigned to this account. Please contact the workspace owner.");
 currentMembership=workspaceMembers[0];activeTenant=currentMembership.bh_tenants;
 const picker=$("workspace-picker"), selector=$("workspace-select");
 if(workspaceMembers.length>1){
  selector.innerHTML=workspaceMembers.map(m=>`<option value="${escapeHtml(m.id)}">${escapeHtml(m.bh_tenants.brand_name||m.bh_tenants.name)}</option>`).join("");
  selector.value=currentMembership.id;picker.classList.remove("hidden");
  selector.onchange=async()=>{const selected=workspaceMembers.find(m=>m.id===selector.value);if(!selected)return;currentMembership=selected;activeTenant=selected.bh_tenants;try{await applyWorkspace();}catch(err){say("app-message",err.message,true);}};
 }else{picker.classList.add("hidden");selector.onchange=null;}
 const {data:adminRow,error:adminError}=await supabase.from("bh_platform_admins").select("user_id").eq("user_id",currentUser.id).maybeSingle();
 if(adminError) throw adminError;
 isPlatformAdmin=!!adminRow;$("platform-tab").classList.toggle("hidden",!isPlatformAdmin);
 showDashboard();
 await applyWorkspace();
 if(isPlatformAdmin) await loadPlatformTenants();
}
async function applyWorkspace(){
 if(!activeTenant||["suspended","closed"].includes(activeTenant.status)) throw new Error("This business workspace is unavailable.");
 $("tenant-title").textContent=activeTenant.brand_name||activeTenant.name;
 $("identity").textContent=currentUser.email+" · "+currentMembership.role;
 $("role-label").textContent="WORKSPACE "+currentMembership.role.toUpperCase();
 document.documentElement.style.setProperty("--purple",activeTenant.primary_color||"#6558d3");
 $("brand-form").elements.namedItem("brand_name").value=activeTenant.brand_name||activeTenant.name;
 $("brand-form").elements.namedItem("primary_color").value=activeTenant.primary_color||"#6558d3";
 const canWrite=["owner","admin","manager","staff"].includes(currentMembership.role);
 for(const id of ["lead-form","product-form","order-form"])$(id).classList.toggle("hidden",!canWrite);
 $("brand-form").classList.toggle("hidden",!["owner","admin"].includes(currentMembership.role));
 await refreshDashboard();
}
async function loadPlatformTenants(){
 const {data,error}=await supabase.from("bh_tenants").select("id,name,slug,status,brand_name,created_at").order("created_at",{ascending:false}).limit(100);
 if(error)throw error;
 $("tenant-list").innerHTML=data?.length?data.map(t=>`<article class="data-row tenant-row"><div><b>${escapeHtml(t.brand_name||t.name)}</b><small>${escapeHtml(t.slug)} · ${escapeHtml(t.status)} · ${new Date(t.created_at).toLocaleDateString()}</small></div><div class="tenant-actions"><select aria-label="Workspace status" data-tenant-status="${t.id}"><option value="trial" ${t.status==="trial"?"selected":""}>Trial</option><option value="active" ${t.status==="active"?"selected":""}>Active</option><option value="suspended" ${t.status==="suspended"?"selected":""}>Suspended</option><option value="closed" ${t.status==="closed"?"selected":""}>Closed</option></select><button class="outline-button tenant-save" data-tenant-save="${t.id}">Save status</button></div></article>`).join(""):"<p class='muted'>No tenant workspaces found.</p>";
 $("tenant-list").querySelectorAll("[data-tenant-save]").forEach(button=>button.addEventListener("click",async()=>{const id=button.dataset.tenantSave;const status=$("tenant-list").querySelector(`[data-tenant-status="${id}"]`).value;button.disabled=true;try{const {error}=await supabase.rpc("bh_platform_set_tenant_status",{p_tenant_id:id,p_status:status});if(error)throw error;say("app-message","Workspace status updated.");await loadPlatformTenants();}catch(err){say("app-message",err.message,true)}finally{button.disabled=false}}));
}

async function count(table){const {count,error}=await supabase.from(table).select("id",{count:"exact",head:true}).eq("tenant_id",activeTenant.id);if(error)throw error;return count??0}
async function refreshDashboard(){
 const [leads,products,orders,conversations]=await Promise.all([count("bh_leads"),count("bh_products"),count("bh_orders"),count("bh_conversations")]);
 $("lead-count").textContent=leads;$("product-count").textContent=products;$("order-count").textContent=orders;$("conversation-count").textContent=conversations;
 await Promise.all([loadLeads(),loadProducts(),loadOrders(),loadConversations()]);
}
async function renderRows(table,target,columns,empty){
 const {data,error}=await supabase.from(table).select(columns.select).eq("tenant_id",activeTenant.id).order(columns.order||"created_at",{ascending:false}).limit(50);
 if(error)throw error;
 $(target).innerHTML=data?.length?data.map(row=>columns.render(row)).join(""):`<p class="muted empty">${empty}</p>`;
}
const row=(title,detail)=>`<article class="data-row"><div><b>${escapeHtml(title)}</b><small>${escapeHtml(detail)}</small></div></article>`;
const rowWithActions=(title,detail,id,kind)=>`<article class="data-row"><div><b>${escapeHtml(title)}</b><small>${escapeHtml(detail)}</small></div><div class="row-actions"><button type="button" class="outline-button" data-edit-${kind}="${escapeHtml(id)}">Edit</button>${["owner","admin"].includes(currentMembership.role)?`<button type="button" class="danger-button" data-delete-${kind}="${escapeHtml(id)}">Delete</button>`:""}</div></article>`;
async function loadLeads(){await renderRows("bh_leads","leads-list",{select:"id,name,phone,email,stage,created_at",render:r=>rowWithActions(r.name,[r.phone,r.email,r.stage].filter(Boolean).join(" · "),r.id,"lead")}, "No leads yet. Add your first enquiry above.");bindCrudButtons("leads-list","bh_leads","lead",["name","phone","email","stage"]);}
async function loadProducts(){await renderRows("bh_products","products-list",{select:"id,name,sku,price,is_active,created_at",render:r=>rowWithActions(r.name,[r.sku,money(r.price),r.is_active?"Active":"Inactive"].filter(Boolean).join(" · "),r.id,"product")}, "No products yet. Add your first catalogue item.");bindCrudButtons("products-list","bh_products","product",["name","sku","price","is_active"]);}
async function loadOrders(){await renderRows("bh_orders","orders-list",{select:"id,order_number,customer_name,customer_phone,total_amount,status,created_at",render:r=>rowWithActions(r.order_number+" · "+r.customer_name,[r.customer_phone,money(r.total_amount),r.status].filter(Boolean).join(" · "),r.id,"order")}, "No orders have been recorded yet.");bindCrudButtons("orders-list","bh_orders","order",["customer_name","customer_phone","total_amount","status"]);}
async function bindCrudButtons(target,table,kind,fields){
 const host=$(target);
 host.querySelectorAll("[data-edit-"+kind+"]").forEach(button=>button.addEventListener("click",async()=>{
  const id=button.getAttribute("data-edit-"+kind);
  const {data,error}=await supabase.from(table).select(fields.join(",")).eq("id",id).eq("tenant_id",activeTenant.id).maybeSingle();
  if(error||!data){say("app-message",error?.message||"Record unavailable.",true);return;}
  const form=document.createElement("form");form.className="edit-inline-form";form.setAttribute("aria-label","Edit "+kind);
  for(const field of fields){
   const label=document.createElement("label");label.textContent=field.replaceAll("_"," ");let input;
   const choices={stage:["new","contacted","qualified","won","lost"],status:["new","confirmed","processing","dispatched","delivered","cancelled"]};
   if(choices[field]){input=document.createElement("select");for(const value of choices[field]){const option=document.createElement("option");option.value=value;option.textContent=value[0].toUpperCase()+value.slice(1);input.append(option);}input.value=data[field]||choices[field][0];}
   else{input=document.createElement("input");if(typeof data[field]==="boolean"){input.type="checkbox";input.checked=data[field];}else{input.value=data[field]??"";if(["price","total_amount"].includes(field)){input.type="number";input.min="0";input.step="0.01";}}}
   input.name=field;if(["name","customer_name","price","total_amount"].includes(field))input.required=true;
   label.append(input);form.append(label);
  }
  const save=document.createElement("button");save.type="submit";save.className="button";save.textContent="Save";form.append(save);
  const cancel=document.createElement("button");cancel.type="button";cancel.className="outline-button";cancel.textContent="Cancel";cancel.onclick=()=>form.remove();form.append(cancel);
  button.closest(".data-row").after(form);
  form.onsubmit=async event=>{event.preventDefault();save.disabled=true;const values={};for(const field of fields){const input=form.elements.namedItem(field);values[field]=input.type==="checkbox"?input.checked:input.value.trim();if(["phone","email","sku","customer_phone"].includes(field)&&!values[field])values[field]=null;if(["price","total_amount"].includes(field))values[field]=Number(values[field]);}
   try{const result=await supabase.from(table).update(values).eq("id",id).eq("tenant_id",activeTenant.id);if(result.error)throw result.error;form.remove();await refreshDashboard();say("app-message",kind+" updated.");}catch(err){say("app-message",err.message,true);save.disabled=false;}
  };
 }));
 host.querySelectorAll("[data-delete-"+kind+"]").forEach(button=>button.addEventListener("click",async()=>{
  if(!confirm("Delete this "+kind+"? This cannot be undone."))return;button.disabled=true;
  try{const result=await supabase.from(table).delete().eq("id",button.getAttribute("data-delete-"+kind)).eq("tenant_id",activeTenant.id);if(result.error)throw result.error;await refreshDashboard();say("app-message",kind+" deleted.");}catch(err){say("app-message",err.message,true);button.disabled=false;}
 }));
}
async function loadConversations(){await renderRows("bh_conversations","conversations-list",{select:"contact_name,contact_phone,channel,status,last_message_at,created_at",render:r=>row(r.contact_name||r.contact_phone||"Customer",[r.channel,r.status,r.last_message_at?new Date(r.last_message_at).toLocaleString():""].filter(Boolean).join(" · "))},"No conversations are available yet.");}
async function withTenantInsert(table,values){const {error}=await supabase.from(table).insert({...values,tenant_id:activeTenant.id});if(error)throw error;await refreshDashboard();}
$("login-form").addEventListener("submit",async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;say("auth-message","Signing in…");try{const {error}=await supabase.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});if(error)throw error;}catch(err){say("auth-message",err.message||"Unable to sign in.",true)}finally{button.disabled=false}});
$("password-update").addEventListener("submit",async e=>{e.preventDefault();try{const {error}=await supabase.auth.updateUser({password:$("new-password").value});if(error)throw error;$("password-update").classList.add("hidden");$("login-form").classList.remove("hidden");say("auth-message","Password updated. Sign in with your new password.");}catch(err){say("password-message",err.message,true)}});
$("forgot").addEventListener("click",async()=>{const email=$("email").value.trim();if(!email){say("auth-message","Enter your email address first.",true);return}try{const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});if(error)throw error;say("auth-message","If the account exists, a password reset email has been sent. Check your inbox.");}catch(err){say("auth-message",err.message,true)}});
$("logout").addEventListener("click",async()=>{const {error}=await supabase.auth.signOut();if(error)say("app-message",error.message,true);});
$("lead-form").addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget;try{await withTenantInsert("bh_leads",{name:f.elements.namedItem("name").value.trim(),phone:f.elements.namedItem("phone").value.trim()||null,email:f.elements.namedItem("email").value.trim()||null,created_by:currentUser.id});f.reset();say("app-message","Lead saved.");}catch(err){say("app-message",err.message,true)}});
$("product-form").addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget;try{await withTenantInsert("bh_products",{name:f.elements.namedItem("name").value.trim(),sku:f.elements.namedItem("sku").value.trim()||null,price:Number(f.elements.namedItem("price").value),currency:"INR"});f.reset();say("app-message","Product saved.");}catch(err){say("app-message",err.message,true)}});
$("order-form").addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget;try{await withTenantInsert("bh_orders",{order_number:"AH-"+crypto.randomUUID().slice(0,8).toUpperCase(),customer_name:f.elements.namedItem("customer_name").value.trim(),customer_phone:f.elements.namedItem("customer_phone").value.trim()||null,total_amount:Number(f.elements.namedItem("total_amount").value),currency:"INR",created_by:currentUser.id});f.reset();say("app-message","Order saved.");}catch(err){say("app-message",err.message,true)}});
$("brand-form").addEventListener("submit",async e=>{e.preventDefault();if(!["owner","admin"].includes(currentMembership.role)){say("settings-message","Only workspace owners and admins can update branding.",true);return}const f=e.currentTarget;try{const {error}=await supabase.from("bh_tenants").update({brand_name:f.elements.namedItem("brand_name").value.trim()||activeTenant.name,primary_color:f.elements.namedItem("primary_color").value}).eq("id",activeTenant.id);if(error)throw error;activeTenant.brand_name=f.elements.namedItem("brand_name").value.trim()||activeTenant.name;activeTenant.primary_color=f.elements.namedItem("primary_color").value;document.documentElement.style.setProperty("--purple",activeTenant.primary_color);say("settings-message","Brand settings saved.");}catch(err){say("settings-message",err.message,true)}});
document.querySelectorAll(".tab").forEach(button=>button.addEventListener("click",()=>{document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b===button));document.querySelectorAll(".tab-panel").forEach(p=>p.classList.toggle("hidden",p.id!=="tab-"+button.dataset.tab));}));
supabase.auth.onAuthStateChange((event,session)=>{if(event==="PASSWORD_RECOVERY"){$("login-form").classList.add("hidden");$("password-update").classList.remove("hidden");showLogin();return}if(event==="SIGNED_OUT"||!session){currentUser=null;activeTenant=null;workspaceMembers=[];currentMembership=null;isPlatformAdmin=false;$("platform-tab").classList.add("hidden");showLogin();$("connection").textContent="Signed out";return}if(["INITIAL_SESSION","SIGNED_IN","TOKEN_REFRESHED","USER_UPDATED"].includes(event)){currentUser=session.user;queueMicrotask(()=>{loadWorkspace().then(()=>{$("connection").textContent="Connected securely";say("auth-message","");}).catch(err=>{showLogin();say("auth-message",err.message,true);});});}});
$("connection").textContent="Secure connection ready";
