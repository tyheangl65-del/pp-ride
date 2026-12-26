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

  async function showDriverForm() {
    const content = $('pp-cloud-content');
    content.innerHTML = `
      <h3 style="font-weight:800;font-size:17px;margin-bottom:10px">Driver application</h3>
      <form id="pp-driver-form" style="display:grid;gap:9px">
        <input required name="legal_name" placeholder="Legal full name" class="pp-field">
        <label>Date of birth <input required type="date" name="date_of_birth" class="pp-field"></label>
        <input required name="id_card_number" placeholder="National ID card number" class="pp-field">
        <label>ID card photo/PDF <input required type="file" name="id_doc" accept="image/png,image/jpeg,application/pdf"></label>
        <input required name="license_number" placeholder="Driving licence number" class="pp-field">
        <label>Driving licence photo/PDF <input required type="file" name="license_doc" accept="image/png,image/jpeg,application/pdf"></label>
        <div style="font-weight:800;margin-top:8px">Vehicle information</div>
        <input required name="vehicle_make" placeholder="Make (e.g. Toyota)" class="pp-field">
        <input required name="vehicle_model" placeholder="Model (e.g. Prius)" class="pp-field">
        <input required type="number" min="1980" max="2100" name="vehicle_year" placeholder="Year" class="pp-field">
        <input required name="vehicle_color" placeholder="Colour" class="pp-field">
        <input required name="plate_number" placeholder="Plate number" class="pp-field">
        <select required name="vehicle_type" class="pp-field"><option value="normal">Normal car</option><option value="suv">SUV</option><option value="ev">EV</option><option value="alphard">Alphard VIP</option></select>
        <button style="padding:12px;background:#059669;color:white;border-radius:12px;font-weight:800">Submit application</button>
      </form><div id="pp-driver-status" style="margin-top:12px"></div>`;
    $('pp-driver-form').onsubmit = async (e) => {
      e.preventDefault();
      const f=e.currentTarget, d=new FormData(f), btn=f.querySelector('button');
      btn.disabled=true; btn.textContent='Uploading securely…';
      try {
        const idPath=await uploadDoc(d.get('id_doc'),currentProfile.id,'id');
        const licensePath=await uploadDoc(d.get('license_doc'),currentProfile.id,'license');
        const row={
          user_id:currentProfile.id, legal_name:d.get('legal_name'), date_of_birth:d.get('date_of_birth'),
          id_card_number:d.get('id_card_number'), id_document_path:idPath,
          license_number:d.get('license_number'), license_document_path:licensePath,
          vehicle_make:d.get('vehicle_make'), vehicle_model:d.get('vehicle_model'),
          vehicle_year:Number(d.get('vehicle_year')), vehicle_color:d.get('vehicle_color'),
          plate_number:d.get('plate_number'), vehicle_type:d.get('vehicle_type')
        };
        const {error}=await client.from('driver_applications').insert(row);
        if(error) throw error;
        $('pp-driver-status').textContent='Application submitted. Status: pending review.';
        notice('Driver application submitted.');
      } catch(err) { $('pp-driver-status').textContent=err.message || 'Submission failed'; notice(err.message || 'Submission failed',true); }
      finally { btn.disabled=false; btn.textContent='Submit application'; }
    };
    const {data,error}=await client.from('driver_applications').select('status,admin_note,created_at').eq('user_id',currentProfile.id).maybeSingle();
    if (!error && data) $('pp-driver-status').textContent='Current status: '+data.status+(data.admin_note?' — '+data.admin_note:'');
  }

  async function showAdmin() {
    const content=$('pp-cloud-content');
    content.innerHTML='<h3 style="font-weight:800;font-size:17px;margin-bottom:12px">Driver applications</h3><div id="pp-admin-list">Loading…</div>';
    const {data,error}=await client.from('driver_applications').select('*').order('created_at',{ascending:false});
    if(error) { $('pp-admin-list').textContent=error.message; return; }
    if(!data.length) { $('pp-admin-list').textContent='No driver applications yet.'; return; }
    $('pp-admin-list').innerHTML=data.map(x=>`
      <article style="background:white;border:1px solid #e2e8f0;border-radius:14px;padding:13px;margin:10px 0">
        <b>${escapeHtml(x.legal_name)}</b> · ${escapeHtml(x.status)}<br>
        <small>${escapeHtml(x.vehicle_make)} ${escapeHtml(x.vehicle_model)} (${x.vehicle_year}) · ${escapeHtml(x.plate_number)}</small>
        <p style="margin:7px 0"><button data-doc="${escapeHtml(x.id_document_path)}" style="color:#047857;text-decoration:underline">View ID</button> · <button data-doc="${escapeHtml(x.license_document_path)}" style="color:#047857;text-decoration:underline">View licence</button></p>
        <input data-note="${x.id}" placeholder="Admin note" value="${escapeHtml(x.admin_note||'')}" class="pp-field">
        <div style="display:flex;gap:7px;margin-top:8px;flex-wrap:wrap">
          <button data-status="approved" data-id="${x.id}" style="background:#059669;color:white;padding:8px 12px;border-radius:9px">Approve</button>
          <button data-status="rejected" data-id="${x.id}" style="background:#b91c1c;color:white;padding:8px 12px;border-radius:9px">Reject</button>
          <button data-status="suspended" data-id="${x.id}" style="background:#475569;color:white;padding:8px 12px;border-radius:9px">Suspend</button>
        </div>
      </article>`).join('');
    content.querySelectorAll('[data-doc]').forEach(b=>b.onclick=async()=>{
      const {data,error}=await client.storage.from('driver-private-docs').createSignedUrl(b.dataset.doc,60);
      if(error) return notice(error.message,true);
      window.open(data.signedUrl,'_blank','noopener');
    });
    content.querySelectorAll('[data-status]').forEach(b=>b.onclick=async()=>{
      const note=content.querySelector('[data-note="'+b.dataset.id+'"]').value;
      const {error}=await client.rpc('admin_review_driver',{application_id:b.dataset.id,new_status:b.dataset.status,note});
      if(error) notice(error.message,true); else { notice('Application '+b.dataset.status+'.'); showAdmin(); }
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
      b.onclick=async()=>{ $('pp-cloud-panel').style.display='block'; if(currentProfile?.role==='admin') await showAdmin(); else await showDriverForm(); };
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
