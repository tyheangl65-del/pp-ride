/* PP Ride cloud layer. Requires Supabase project URL + anon key in supabase-config.js. */
(() => {
  const cfg = window.PP_RIDE_SUPABASE || {};
  const $ = (id) => document.getElementById(id);
  const ready = () => cfg.url && cfg.anonKey && window.supabase?.createClient;
  let client = null;
  let currentProfile = null;

  function notice(message, bad = false) {
    let el = $('pp-cloud-notice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pp-cloud-notice';
      el.style.cssText = 'position:fixed;z-index:99999;left:16px;right:16px;bottom:18px;padding:13px 16px;border-radius:14px;background:#0f172a;color:white;font:600 13px Inter,sans-serif;box-shadow:0 8px 30px #0004';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.style.background = bad ? '#991b1b' : '#0f172a';
    el.hidden = false;
    clearTimeout(notice.timer);
    notice.timer = setTimeout(() => { el.hidden = true; }, 5500);
  }

  function ensurePanel() {
    if ($('pp-cloud-panel')) return;
    const panel = document.createElement('section');
    panel.id = 'pp-cloud-panel';
    panel.style.cssText = 'display:none;position:fixed;z-index:9998;inset:12px;background:#f8fafc;color:#0f172a;border-radius:20px;padding:18px;overflow:auto;box-shadow:0 10px 50px #0008;font:14px Inter,sans-serif';
    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 style="font-size:20px;font-weight:800">PP Ride Cloud</h2><button id="pp-cloud-close" style="padding:8px 12px;background:#0f172a;color:white;border-radius:10px">Close</button></div>
      <div id="pp-cloud-content" style="margin-top:16px"></div>`;
    document.body.appendChild(panel);
    $('pp-cloud-close').onclick = () => panel.style.display = 'none';
  }

  async function uploadDoc(file, userId, label) {
    if (!file) throw new Error('Please select both ID and driving licence documents.');
    if (!['image/jpeg','image/png','application/pdf'].includes(file.type)) throw new Error('Documents must be JPG, PNG, or PDF.');
    if (file.size > 10 * 1024 * 1024) throw new Error('Each document must be smaller than 10 MB.');
    const ext = file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g,'') || 'bin';
    const path = userId + '/' + label + '-' + crypto.randomUUID() + '.' + ext;
    const { error } = await client.storage.from('driver-private-docs').upload(path, file, { upsert:false, contentType:file.type });
    if (error) throw error;
    return path;
  }

  async function showDriverProfile() {
    const content=$('pp-cloud-content');
    const [{data:profile,error:pErr},{data:ratings,error:rErr}] = await Promise.all([
      client.from('driver_profiles').select('*').eq('user_id',currentProfile.id).maybeSingle(),
      client.from('driver_ratings').select('rating,comment,created_at').eq('driver_id',currentProfile.id).order('created_at',{ascending:false})
    ]);
    if(pErr) { content.textContent=pErr.message; return; }
    const p=profile||{};
    const avg=ratings?.length ? (ratings.reduce((n,x)=>n+x.rating,0)/ratings.length).toFixed(1) : 'New';
    content.innerHTML=`
      <h3 style="font-weight:800;font-size:18px">Driver profile</h3>
      <p style="margin:6px 0 14px;color:#475569">Your public driver card · ⭐ ${avg} (${ratings?.length||0} ratings)</p>
      <form id="pp-driver-profile-form" style="display:grid;gap:9px">
        <input name="vehicle_make" placeholder="Vehicle make" value="${escapeHtml(p.vehicle_make||'')}" class="pp-field">
        <input name="vehicle_model" placeholder="Vehicle model" value="${escapeHtml(p.vehicle_model||'')}" class="pp-field">
        <input name="vehicle_year" type="number" min="1980" max="2100" placeholder="Vehicle year" value="${escapeHtml(p.vehicle_year||'')}" class="pp-field">
        <input name="vehicle_color" placeholder="Vehicle colour" value="${escapeHtml(p.vehicle_color||'')}" class="pp-field">
        <input name="plate_number" placeholder="Plate number" value="${escapeHtml(p.plate_number||'')}" class="pp-field">
        <select name="vehicle_type" class="pp-field">
          <option value="normal" ${p.vehicle_type==='normal'?'selected':''}>Normal car</option>
          <option value="suv" ${p.vehicle_type==='suv'?'selected':''}>SUV</option>
          <option value="ev" ${p.vehicle_type==='ev'?'selected':''}>EV</option>
          <option value="alphard" ${p.vehicle_type==='alphard'?'selected':''}>Alphard VIP</option>
        </select>
        <textarea name="bio" placeholder="Short driver introduction" class="pp-field" rows="3">${escapeHtml(p.bio||'')}</textarea>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="is_available" ${p.is_available?'checked':''}> Available for rides</label>
        <button style="padding:12px;background:#059669;color:white;border-radius:12px;font-weight:800">Save driver profile</button>
      </form>
      <h4 style="font-weight:800;margin-top:18px">Customer ratings</h4>
      <div>${ratings?.length?ratings.map(x=>`<p style="padding:9px;border-bottom:1px solid #e2e8f0">⭐ ${x.rating}/5 — ${escapeHtml(x.comment||'No comment')}</p>`).join(''):'No ratings yet.'}</div>`;
    $('pp-driver-profile-form').onsubmit=async e=>{
      e.preventDefault(); const d=new FormData(e.currentTarget), btn=e.currentTarget.querySelector('button');
      const row={user_id:currentProfile.id,vehicle_make:d.get('vehicle_make')||'',vehicle_model:d.get('vehicle_model')||'',vehicle_year:d.get('vehicle_year')?Number(d.get('vehicle_year')):null,vehicle_color:d.get('vehicle_color')||'',plate_number:d.get('plate_number')||'',vehicle_type:d.get('vehicle_type'),bio:d.get('bio')||'',is_available:d.get('is_available')==='on',updated_at:new Date().toISOString()};
      btn.disabled=true;
      const {error}=await client.from('driver_profiles').upsert(row,{onConflict:'user_id'});
      btn.disabled=false; if(error) notice(error.message,true); else notice('Driver profile saved.');
    };
  }

  async function showCustomerDrivers() {
    const content=$('pp-cloud-content');
    content.innerHTML='<h3 style="font-weight:800;font-size:18px">Our drivers</h3><div id="pp-driver-directory">Loading…</div>';
    const {data:drivers,error}=await client.from('driver_profiles').select('*');
    if(error) { $('pp-driver-directory').textContent=error.message; return; }
    const ids=(drivers||[]).map(x=>x.user_id);
    const [{data:profiles},{data:ratings}] = await Promise.all([
      ids.length?client.from('profiles').select('id,display_name,email').in('id',ids):Promise.resolve({data:[]}),
      ids.length?client.from('driver_ratings').select('driver_id,rating,comment').in('driver_id',ids):Promise.resolve({data:[]})
    ]);
    const people=profiles||[], reviews=ratings||[];
    $('pp-driver-directory').innerHTML=drivers?.length?drivers.map(d=>{
      const person=people.find(p=>p.id===d.user_id)||{}, rr=reviews.filter(r=>r.driver_id===d.user_id);
      const avg=rr.length?(rr.reduce((n,r)=>n+r.rating,0)/rr.length).toFixed(1):'New';
      return `<article style="background:white;border:1px solid #e2e8f0;border-radius:14px;padding:13px;margin:10px 0">
        <b>${escapeHtml(person.display_name||person.email||'Driver')}</b> · ⭐ ${avg} (${rr.length})
        <p style="color:#475569;margin:5px 0">${escapeHtml([d.vehicle_make,d.vehicle_model,d.vehicle_year,d.vehicle_color].filter(Boolean).join(' '))} · ${escapeHtml(d.vehicle_type||'')}</p>
        <p style="color:#475569;margin:5px 0">${escapeHtml(d.bio||'')}</p>
        <form data-rate-form="${d.user_id}" style="display:flex;gap:7px;flex-wrap:wrap;margin-top:8px">
          <select name="rating" class="pp-field" style="width:90px"><option value="5">5 ★</option><option value="4">4 ★</option><option value="3">3 ★</option><option value="2">2 ★</option><option value="1">1 ★</option></select>
          <input name="comment" class="pp-field" style="flex:1;min-width:130px" placeholder="Review (optional)">
          <button style="background:#059669;color:white;padding:8px 12px;border-radius:9px">Rate driver</button>
        </form>
      </article>`;
    }).join(''):'No drivers have been added yet.';
    content.querySelectorAll('[data-rate-form]').forEach(form=>form.onsubmit=async e=>{
      e.preventDefault(); const d=new FormData(form);
      const {error}=await client.from('driver_ratings').insert({driver_id:form.dataset.rateForm,rater_id:currentProfile.id,rating:Number(d.get('rating')),comment:d.get('comment')||''});
      if(error) notice(error.code==='23505'?'You have already rated this driver.':error.message,true);
      else {notice('Thanks for rating this driver!');showCustomerDrivers();}
    });
  }

  async function showAdmin() {
    const content=$('pp-cloud-content');
    content.innerHTML='<h3 style="font-weight:800;font-size:18px">Admin · Driver management</h3><p style="color:#64748b;margin:5px 0 12px">Assign existing customer accounts as drivers. No driver applications.</p><div id="pp-admin-users">Loading users…</div>';
    const {data,error}=await client.from('profiles').select('id,email,display_name,role,created_at').order('created_at',{ascending:false});
    if(error) { $('pp-admin-users').textContent=error.message; return; }
    $('pp-admin-users').innerHTML=data.map(u=>`
      <article style="background:white;border:1px solid #e2e8f0;border-radius:14px;padding:13px;margin:9px 0">
        <b>${escapeHtml(u.display_name||u.email)}</b><br><small>${escapeHtml(u.email)} · ${escapeHtml(u.role)}</small>
        <div style="display:flex;gap:8px;margin-top:9px;flex-wrap:wrap">
          ${u.role==='customer'?'<button data-assign="'+u.id+'" style="background:#059669;color:white;padding:8px 12px;border-radius:9px">Make driver</button>':''}
          ${u.role==='driver'?'<button data-remove="'+u.id+'" style="background:#b91c1c;color:white;padding:8px 12px;border-radius:9px">Remove driver role</button>':''}
        </div>
      </article>`).join('')||'No accounts found.';
    content.querySelectorAll('[data-assign]').forEach(b=>b.onclick=async()=>{
      b.disabled=true; const {error}=await client.rpc('admin_set_driver_role',{target_user_id:b.dataset.assign,make_driver:true});
      if(error) notice(error.message,true); else {notice('User assigned as driver.');showAdmin();}
    });
    content.querySelectorAll('[data-remove]').forEach(b=>b.onclick=async()=>{
      b.disabled=true; const {error}=await client.rpc('admin_set_driver_role',{target_user_id:b.dataset.remove,make_driver:false});
      if(error) notice(error.message,true); else {notice('Driver role removed.');showAdmin();}
    });
  }

  function escapeHtml(v) { return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function addStyles() {
    if($('pp-cloud-styles')) return;
    const s=document.createElement('style'); s.id='pp-cloud-styles';
    s.textContent='.pp-field{width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:10px;background:white;color:#0f172a}';
    document.head.appendChild(s);
  }

  async function init() {
    if(!ready()) { console.warn('PP Ride cloud not configured. Add Supabase URL and anon key to supabase-config.js.'); return; }
    client=window.supabase.createClient(cfg.url,cfg.anonKey);
    window.ppRideSupabaseClient=client;
    ensurePanel(); addStyles();
    const tgTest=$('test-tg-btn');
    if(tgTest) tgTest.addEventListener('click',async()=>{
      const status=$('tg-test-status'), badge=$('tg-config-badge');
      if(currentProfile?.role!=='admin') { notice('Only the admin can test Telegram dispatch.',true); return; }
      tgTest.disabled=true; tgTest.textContent='Sending…';
      if(status) { status.textContent='Sending secure test…'; status.className='text-[11px] font-semibold pt-0.5 text-sky-300'; status.classList.remove('hidden'); }
      try {
        const {data,error}=await client.functions.invoke('telegram-dispatch',{body:{action:'test'}});
        if(error) throw error;
        if(!data?.ok) throw new Error(data?.error||'Telegram test failed.');
        if(status) { status.textContent='Connected — test message sent.'; status.className='text-[11px] font-semibold pt-0.5 text-emerald-300'; }
        if(badge) { badge.textContent='Connected'; badge.className='text-[10px] font-semibold bg-emerald-900 text-emerald-300 px-2 py-0.5 rounded-full'; }
      } catch(e) {
        if(status) { status.textContent=e.message||'Telegram test failed.'; status.className='text-[11px] font-semibold pt-0.5 text-red-300'; }
        notice(e.message||'Telegram test failed.',true);
      } finally { tgTest.disabled=false; tgTest.textContent='Send Test'; }
    });
    const form=$('auth-form');
    if(form) form.addEventListener('submit',async(e)=>{
      e.preventDefault(); e.stopImmediatePropagation();
      const email=$('auth-identifier').value.trim().toLowerCase(), password=$('auth-password').value;
      const err=$('auth-error');
      const showErr=m=>{err.textContent=m;err.classList.remove('hidden');};
      err.classList.add('hidden');
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr('Cloud login currently requires an email address.');
      if(password.length<6) return showErr('Password must be at least 6 characters.');
      const submit=$('auth-submit-btn') || form.querySelector('[type=submit]');
      if(submit) submit.disabled=true;
      try {
        let result;
        if(window.ppRideAuthMode==='register' || document.getElementById('tab-register')?.classList.contains('bg-white')) {
          const fullName=$('auth-name').value.trim();
          if(fullName.length<2) throw new Error('Enter your full name.');
          if(typeof state!=='undefined' && (!state.registerOtp || state.registerOtpTarget!==email || $('auth-otp-input').value.trim()!==state.registerOtp)) throw new Error('Enter the valid email verification code first.');
          result=await client.auth.signUp({email,password,options:{data:{full_name:fullName}}});
          if(result.error) throw result.error;
          if(!result.data.session) { notice('Check your email to confirm your account, then log in.'); return; }
        } else {
          result=await client.auth.signInWithPassword({email,password});
          if(result.error) throw result.error;
        }
        await acceptSession(result.data.session);
      } catch(ex) { showErr(ex.message||'Authentication failed.'); }
      finally { if(submit) submit.disabled=false; }
    },true);

    async function acceptSession(session) {
      if(!session?.user) return;
      const u=session.user;
      let {data:profile,error}=await client.from('profiles').select('*').eq('id',u.id).maybeSingle();
      if(error) throw error;
      if(!profile) {
        const ins=await client.from('profiles').insert({id:u.id,email:u.email,display_name:u.user_metadata?.full_name||''}).select().single();
        if(ins.error) throw ins.error; profile=ins.data;
      }
      currentProfile=profile;
      window.ppRideCloudUser=profile;
      window.dispatchEvent(new CustomEvent('pp-ride-cloud-user',{detail:profile}));
      if(typeof state!=='undefined') {
        state.user={name:profile.display_name||profile.email,identifier:profile.email,id:profile.id,role:profile.role};
        if(typeof updateUserUI==='function') updateUserUI(state.user);
      }
      if(typeof hideScreen==='function') hideScreen('screen-auth');
      if(typeof showScreen==='function') showScreen('screen-home');
      $('header-user-badge') && ($('header-user-badge').textContent=profile.display_name||profile.email);
      if(profile.role==='admin') notice('Admin cloud access active.');
      else notice('Signed in securely. Your account syncs across devices.');
      showCloudButtons();
    }
    function showCloudButtons() {
      const header=document.querySelector('header');
      if(!header || $('pp-cloud-open')) return;
      // The header itself uses pointer-events:none; put the action inside its
      // right-hand pointer-events:auto container so it is visible and tappable.
      const actions=header.querySelector('.pointer-events-auto:last-child') || header;
      const b=document.createElement('button'); b.id='pp-cloud-open'; b.type='button'; b.textContent='Driver / Admin';
      b.style.cssText='pointer-events:auto;position:relative;z-index:1000;background:#059669;color:white;padding:9px 12px;border-radius:999px;font-size:12px;font-weight:800;margin-left:6px;white-space:nowrap;box-shadow:0 4px 12px #0003';
      actions.appendChild(b);
      b.onclick=async()=>{ $('pp-cloud-panel').style.display='block'; if(currentProfile?.role==='admin') await showAdmin(); else if(currentProfile?.role==='driver') await showDriverProfile(); else await showCustomerDrivers(); };
    }
    const {data:{session}}=await client.auth.getSession();
    if(session) { try { await acceptSession(session); } catch(e) { notice(e.message,true); } }
    client.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT') { currentProfile=null; window.location.reload(); }
      else if(event==='SIGNED_IN' && session) setTimeout(()=>acceptSession(session).catch(e=>notice(e.message,true)),0);
    });
    const logout=$('logout-btn');
    if(logout) logout.addEventListener('click',async()=>{ await client.auth.signOut(); },true);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
