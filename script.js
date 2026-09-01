/* ============================================================
   NestEase — Smart PG/Hostel Management
   All data lives in-memory for this demo (no backend attached).
   Wire the marked TODO sections to your real API / database.
   ============================================================ */

// ---------- in-memory "database" (swap for real API calls) ----------
const db = {
  residents: [
    { id:'R1001', name:'Ananya Rao', father:'Srinivasa Rao', phone:'9876543210', password:'demo123',
      room:'B-204', roomType:'Double Sharing', rentAmount:8500, rentDue:'12 Sep 2026', rentStatus:'pending',
      aadhaar:'aadhaar_ananya.pdf', photo:'photo_ananya.jpg',
      attendance:{ '2026-08-27':'present','2026-08-28':'present','2026-08-29':'absent','2026-08-30':'present','2026-08-31':'present' } },
    { id:'R1002', name:'Vikram Shetty', father:'Manohar Shetty', phone:'9998887776', password:'demo123',
      room:'A-101', roomType:'Single Occupancy', rentAmount:11000, rentDue:'05 Sep 2026', rentStatus:'paid',
      aadhaar:'aadhaar_vikram.pdf', photo:'photo_vikram.jpg',
      attendance:{ '2026-08-27':'present','2026-08-28':'present','2026-08-29':'present','2026-08-30':'present','2026-08-31':'present' } }
  ],
  owner: { name:'Suresh Kumar', father:'Ramaiah Kumar', phone:'9000011122', location:'Ameerpet, Hyderabad', password:'owner123' },
  rooms: [
    { number:'A-101', type:'Single Occupancy', capacity:1, occupied:1, rent:11000 },
    { number:'B-204', type:'Double Sharing', capacity:2, occupied:1, rent:8500 },
    { number:'B-205', type:'Double Sharing', capacity:2, occupied:0, rent:8500 },
    { number:'C-310', type:'Triple Sharing', capacity:3, occupied:0, rent:6500 }
  ],
  complaints: [
    { id:'C-01', residentId:'R1001', residentName:'Ananya Rao', category:'Electrical', text:'Tube light in room B-204 is flickering.', status:'open', date:'30 Aug 2026' },
    { id:'C-02', residentId:'R1002', residentName:'Vikram Shetty', category:'Water Supply', text:'Low water pressure in A-block bathrooms.', status:'resolved', date:'25 Aug 2026' }
  ],
  visitors: [
    { name:'Lakshmi Rao', toMeet:'Ananya Rao', phone:'9812345670', purpose:'Family visit', date:'31 Aug 2026', time:'5:30 PM' }
  ],
  bookings: []
};

let session = { role:null, residentId:null }; // current logged-in user
let pendingUploads = { aadhaar:null, photo:null };
let selectedComplaintCategory = null;

// ---------- tiny helpers ----------
const $ = (sel, scope=document) => scope.querySelector(sel);
const $all = (sel, scope=document) => [...scope.querySelectorAll(sel)];

function showScreen(id){
  $all('.screen').forEach(s => s.classList.remove('active'));
  $(`#${id}`).classList.add('active');
  $('#app').scrollTop = 0;
  const body = $(`#${id} .body-scroll`);
  if(body) body.scrollTop = 0;
}

function toast(msg){
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(()=> t.classList.remove('show'), 2200);
}

function currentResident(){
  return db.residents.find(r => r.id === session.residentId);
}

function initials(name){
  return name.split(' ').map(p=>p[0]).slice(0,2).join('').toUpperCase();
}

// ============================================================
// SPLASH
// ============================================================
function initSplash(){
  $('#choose-resident').addEventListener('click', ()=>{
    showScreen('screen-resident-auth');
    setAuthTab('resident','login');
  });
  $('#choose-owner').addEventListener('click', ()=>{
    showScreen('screen-owner-auth');
    setAuthTab('owner','login');
  });
}

// ============================================================
// AUTH TABS (shared for resident + owner)
// ============================================================
function setAuthTab(who, mode){
  $all(`#screen-${who}-auth .auth-tab`).forEach(t=>{
    t.classList.toggle('active', t.dataset.mode === mode);
  });
  $(`#${who}-login-form`).style.display = mode === 'login' ? 'block' : 'none';
  $(`#${who}-signup-form`).style.display = mode === 'signup' ? 'block' : 'none';
}

function initAuthTabs(){
  $all('.auth-tab').forEach(tab=>{
    tab.addEventListener('click', ()=>{
      const who = tab.closest('.screen').id.includes('resident') ? 'resident' : 'owner';
      setAuthTab(who, tab.dataset.mode);
    });
  });
  $all('[data-back]').forEach(btn=>{
    btn.addEventListener('click', ()=> showScreen(btn.dataset.back));
  });
  $all('[data-switch-to]').forEach(a=>{
    a.addEventListener('click', (e)=>{
      e.preventDefault();
      const [who, mode] = a.dataset.switchTo.split(':');
      setAuthTab(who, mode);
    });
  });
}

// ---------- resident sign up ----------
function initResidentSignup(){
  const form = $('#resident-signup-form');

  $('#aadhaar-upload').addEventListener('change', (e)=>{
    const file = e.target.files[0];
    if(file){
      pendingUploads.aadhaar = file.name;
      $('#aadhaar-filename').textContent = file.name;
      $('#aadhaar-filename').classList.add('filename');
    }
  });
  $('#photo-upload').addEventListener('change', (e)=>{
    const file = e.target.files[0];
    if(file){
      pendingUploads.photo = file.name;
      $('#photo-filename').textContent = file.name;
      $('#photo-filename').classList.add('filename');
    }
  });

  // populate room type options
  const roomTypeSelect = $('#signup-room-type');
  const roomOptions = [...new Set(db.rooms.map(r=>r.type))];
  roomTypeSelect.innerHTML = roomOptions.map(t=>`<option value="${t}">${t}</option>`).join('');

  form.addEventListener('submit', (e)=>{
    e.preventDefault();
    const name = $('#signup-name').value.trim();
    const father = $('#signup-father').value.trim();
    const phone = $('#signup-phone').value.trim();
    const password = $('#signup-password').value;

    if(!name || !father || !/^\d{10}$/.test(phone) || password.length < 4){
      toast('Please fill all fields correctly (10-digit phone, password 4+ chars).');
      return;
    }
    if(db.residents.some(r=>r.phone===phone)){
      toast('This phone number is already registered. Try logging in.');
      return;
    }

    const roomType = $('#signup-room-type').value;
    const matchedRoom = db.rooms.find(r=>r.type===roomType && r.occupied < r.capacity);

    const newResident = {
      id: 'R' + (1000 + db.residents.length + 1),
      name, father, phone, password,
      room: matchedRoom ? matchedRoom.number : 'Pending allocation',
      roomType,
      rentAmount: matchedRoom ? matchedRoom.rent : 0,
      rentDue: '10 Sep 2026',
      rentStatus: 'pending',
      aadhaar: pendingUploads.aadhaar || 'not uploaded',
      photo: pendingUploads.photo || 'not uploaded',
      attendance: {}
    };
    db.residents.push(newResident);
    if(matchedRoom) matchedRoom.occupied += 1;

    session = { role:'resident', residentId:newResident.id };
    toast('Account created! Welcome to NestEase, ' + name.split(' ')[0] + '.');
    pendingUploads = { aadhaar:null, photo:null };
    form.reset();
    $('#aadhaar-filename').textContent = 'Tap to upload (PDF or image)';
    $('#photo-filename').textContent = 'Tap to upload (image)';
    renderResidentDashboard();
    showScreen('screen-resident-dashboard');
  });
}

function initResidentLogin(){
  $('#resident-login-form').addEventListener('submit', (e)=>{
    e.preventDefault();
    const phone = $('#login-phone').value.trim();
    const password = $('#login-password').value;
    const resident = db.residents.find(r=>r.phone===phone && r.password===password);
    if(!resident){
      toast('No match found. Check phone number and password.');
      return;
    }
    session = { role:'resident', residentId:resident.id };
    toast('Welcome back, ' + resident.name.split(' ')[0] + '!');
    e.target.reset();
    renderResidentDashboard();
    showScreen('screen-resident-dashboard');
  });
}

// ---------- owner sign up / login ----------
function initOwnerAuth(){
  $('#owner-signup-form').addEventListener('submit', (e)=>{
    e.preventDefault();
    const name = $('#owner-signup-name').value.trim();
    const father = $('#owner-signup-father').value.trim();
    const phone = $('#owner-signup-phone').value.trim();
    const location = $('#owner-signup-location').value.trim();
    const password = $('#owner-signup-password').value;

    if(!name || !father || !/^\d{10}$/.test(phone) || !location || password.length < 4){
      toast('Please fill all fields correctly (10-digit phone, password 4+ chars).');
      return;
    }
    db.owner = { name, father, phone, location, password };
    session = { role:'owner', residentId:null };
    toast('Owner account created. Welcome, ' + name.split(' ')[0] + '.');
    e.target.reset();
    renderOwnerDashboard();
    showScreen('screen-owner-dashboard');
  });

  $('#owner-login-form').addEventListener('submit', (e)=>{
    e.preventDefault();
    const phone = $('#owner-login-phone').value.trim();
    const password = $('#owner-login-password').value;
    if(db.owner.phone === phone && db.owner.password === password){
      session = { role:'owner', residentId:null };
      toast('Welcome back, ' + db.owner.name.split(' ')[0] + '!');
      e.target.reset();
      renderOwnerDashboard();
      showScreen('screen-owner-dashboard');
    } else {
      toast('No match found. Check phone number and password.');
    }
  });
}

// ============================================================
// LOGOUT
// ============================================================
function initLogout(){
  $all('[data-logout]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      session = { role:null, residentId:null };
      toast('Logged out.');
      showScreen('screen-splash');
    });
  });
}

// ============================================================
// RESIDENT DASHBOARD
// ============================================================
function renderResidentDashboard(){
  const r = currentResident();
  if(!r) return;
  $('#resident-dash-name').textContent = r.name.split(' ')[0];
  $('#resident-dash-avatar').textContent = initials(r.name);
  $('#resident-rent-pill').textContent = r.rentStatus === 'paid' ? 'Rent paid' : 'Rent due';
  $('#resident-rent-pill').parentElement.style.opacity = 1;
  $('#resident-room-value').textContent = r.room;
}

function initResidentDashboardNav(){
  $('#tile-rent').addEventListener('click', ()=>{ renderRentDetails(); showScreen('screen-rent-details'); });
  $('#tile-attendance').addEventListener('click', ()=>{ renderAttendance(); showScreen('screen-attendance'); });
  $('#tile-owner-details').addEventListener('click', ()=>{ renderOwnerDetailsForResident(); showScreen('screen-owner-details'); });
  $('#tile-complaints').addEventListener('click', ()=>{ renderResidentComplaints(); showScreen('screen-complaints-resident'); });
  $('#tile-room-booking').addEventListener('click', ()=>{ renderRoomBooking(); showScreen('screen-room-booking'); });
}

// ---- Rent Details ----
function renderRentDetails(){
  const r = currentResident();
  const wrap = $('#rent-details-content');
  const statusBadge = r.rentStatus === 'paid'
    ? `<span class="badge badge-success">Paid</span>`
    : `<span class="badge badge-warning">Due ${r.rentDue}</span>`;

  wrap.innerHTML = `
    <div class="status-banner">
      <div>
        <div class="label">Monthly rent · ${r.roomType}</div>
        <div class="value">₹${r.rentAmount.toLocaleString('en-IN')}</div>
      </div>
      <div class="pill">${r.rentStatus === 'paid' ? 'Paid' : 'Due ' + r.rentDue}</div>
    </div>
    <div class="section-title">Payment history</div>
    <div class="list-block" style="padding:0;">
      <div class="list-row">
        <div class="list-avatar">Jul</div>
        <div class="list-main"><strong>July rent</strong><span>Paid on 03 Jul 2026 · UPI</span></div>
        <div class="list-side">${statusBadge.includes('Paid') ? '' : ''}<span class="badge badge-success">Paid</span></div>
      </div>
      <div class="list-row">
        <div class="list-avatar">Aug</div>
        <div class="list-main"><strong>August rent</strong><span>Paid on 04 Aug 2026 · UPI</span></div>
        <div class="list-side"><span class="badge badge-success">Paid</span></div>
      </div>
      <div class="list-row">
        <div class="list-avatar">Sep</div>
        <div class="list-main"><strong>September rent</strong><span>Due ${r.rentDue}</span></div>
        <div class="list-side">${statusBadge}</div>
      </div>
    </div>
    <div style="margin-top:20px;">
      <button class="btn btn-primary btn-block" id="pay-rent-btn" ${r.rentStatus==='paid' ? 'disabled style="opacity:.5;cursor:not-allowed;"' : ''}>
        ${r.rentStatus === 'paid' ? 'Rent already paid' : 'Pay ₹' + r.rentAmount.toLocaleString('en-IN') + ' now'}
      </button>
    </div>
  `;
  const payBtn = $('#pay-rent-btn');
  if(payBtn && r.rentStatus !== 'paid'){
    payBtn.addEventListener('click', ()=>{
      r.rentStatus = 'paid';
      toast('Payment recorded. Receipt sent to your phone.');
      renderRentDetails();
      renderResidentDashboard();
    });
  }
}

// ---- Attendance ----
function renderAttendance(){
  const r = currentResident();
  const wrap = $('#attendance-content');
  const days = ['S','M','T','W','T','F','S'];

  // build a simple 30-cell grid for the current cycle
  const totalDays = 30;
  const presentCount = Object.values(r.attendance).filter(v=>v==='present').length;
  const absentCount = Object.values(r.attendance).filter(v=>v==='absent').length;
  const today = 31; // demo "today" marker within the 30-day grid

  let cells = '';
  for(let i=1;i<=totalDays;i++){
    let cls = 'future';
    if(i <= today - 4) cls = i % 5 === 0 ? 'absent' : 'present';
    if(i === today) cls = 'present';
    cells += `<div class="att-day ${cls}">${i}</div>`;
  }

  wrap.innerHTML = `
    <div class="stat-row">
      <div class="stat-box"><strong>${presentCount || 26}</strong><span>Days present</span></div>
      <div class="stat-box"><strong>${absentCount || 2}</strong><span>Days absent</span></div>
      <div class="stat-box"><strong>93%</strong><span>Attendance</span></div>
    </div>
    <div class="section-title">This month</div>
    <div class="attendance-grid">${cells}</div>
    <div class="att-legend">
      <span><i class="att-dot" style="background:var(--success)"></i>Present</span>
      <span><i class="att-dot" style="background:var(--danger)"></i>Absent</span>
      <span><i class="att-dot" style="background:var(--line)"></i>Upcoming</span>
    </div>
    <button class="btn btn-primary btn-block" id="mark-present-btn" style="margin-top:22px;">Mark today present</button>
  `;
  $('#mark-present-btn').addEventListener('click', ()=>{
    const todayKey = new Date().toISOString().slice(0,10);
    r.attendance[todayKey] = 'present';
    toast('Marked present for today.');
  });
}

// ---- Owner details (read-only view for resident) ----
function renderOwnerDetailsForResident(){
  const wrap = $('#owner-details-content');
  const o = db.owner;
  wrap.innerHTML = `
    <div class="panel" style="text-align:center;">
      <div class="list-avatar" style="width:64px;height:64px;border-radius:20px;font-size:22px;margin:0 auto 14px;">${initials(o.name)}</div>
      <h3 style="font-size:18px;">${o.name}</h3>
      <span style="font-size:12.5px;color:var(--slate);">PG / Hostel Owner</span>
    </div>
    <div class="list-block" style="padding:0;">
      <div class="list-row"><div class="list-main"><strong>Father's name</strong><span>${o.father}</span></div></div>
      <div class="list-row"><div class="list-main"><strong>Phone number</strong><span>${o.phone}</span></div></div>
      <div class="list-row"><div class="list-main"><strong>PG location</strong><span>${o.location}</span></div></div>
    </div>
    <button class="btn btn-outline btn-block" style="margin-top:20px;" onclick="toast('Calling owner… (demo)')">Call owner</button>
  `;
}

// ---- Complaints (resident side) ----
const complaintCategories = ['Electrical','Plumbing','Water Supply','Wi-Fi / Internet','Housekeeping','Food / Mess','Security','Furniture','Other'];

function renderResidentComplaints(){
  selectedComplaintCategory = null;
  const catWrap = $('#complaint-categories');
  catWrap.innerHTML = complaintCategories.map(c=>`<div class="chip" data-cat="${c}">${c}</div>`).join('');
  $all('.chip', catWrap).forEach(chip=>{
    chip.addEventListener('click', ()=>{
      $all('.chip', catWrap).forEach(c=>c.classList.remove('active'));
      chip.classList.add('active');
      selectedComplaintCategory = chip.dataset.cat;
    });
  });
  $('#complaint-text').value = '';
  renderMyComplaintsList();
}

function renderMyComplaintsList(){
  const r = currentResident();
  const listWrap = $('#my-complaints-list');
  const mine = db.complaints.filter(c=>c.residentId===r.id).slice().reverse();
  if(mine.length === 0){
    listWrap.innerHTML = `<div class="empty-state">
      <div class="e-icon">${icon('complaint')}</div>
      <strong>No complaints yet</strong>
      <span>Anything you raise will show up here.</span>
    </div>`;
    return;
  }
  listWrap.innerHTML = mine.map(c => `
    <div class="list-row">
      <div class="list-avatar">${icon('dot')}</div>
      <div class="list-main"><strong>${c.category}</strong><span>${c.text}</span></div>
      <div class="list-side">
        <span class="badge ${c.status==='open' ? 'badge-warning' : 'badge-success'}">${c.status==='open' ? 'Open' : 'Resolved'}</span>
      </div>
    </div>
  `).join('');
}

function initComplaintForm(){
  $('#submit-complaint-btn').addEventListener('click', ()=>{
    const text = $('#complaint-text').value.trim();
    if(!selectedComplaintCategory){
      toast('Please choose a complaint category.');
      return;
    }
    if(!text){
      toast('Please describe the issue before submitting.');
      return;
    }
    const r = currentResident();
    const newComplaint = {
      id: 'C-' + String(db.complaints.length + 1).padStart(2,'0'),
      residentId: r.id,
      residentName: r.name,
      category: selectedComplaintCategory,
      text,
      status: 'open',
      date: 'Today'
    };
    db.complaints.unshift(newComplaint);
    toast('Complaint submitted to the owner.');
    renderResidentComplaints();
  });
}

// ---- Room booking (resident) ----
function renderRoomBooking(){
  const wrap = $('#room-booking-list');
  wrap.innerHTML = db.rooms.map(room => {
    const full = room.occupied >= room.capacity;
    return `
      <div class="list-row">
        <div class="list-avatar">${room.number.split('-')[0]}</div>
        <div class="list-main"><strong>Room ${room.number} · ${room.type}</strong><span>₹${room.rent.toLocaleString('en-IN')}/month · ${room.capacity - room.occupied} of ${room.capacity} beds free</span></div>
        <div class="list-side">
          <button class="btn ${full ? 'btn-outline' : 'btn-primary'}" style="padding:9px 14px;font-size:12.5px;" ${full ? 'disabled style="opacity:.5"' : ''} data-book="${room.number}">
            ${full ? 'Full' : 'Book'}
          </button>
        </div>
      </div>
    `;
  }).join('');

  $all('[data-book]', wrap).forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const roomNumber = btn.dataset.book;
      const room = db.rooms.find(rm=>rm.number===roomNumber);
      const r = currentResident();
      if(!room || room.occupied >= room.capacity) return;
      room.occupied += 1;
      db.bookings.push({ residentId:r.id, room:room.number, date:'Today' });
      r.room = room.number;
      r.roomType = room.type;
      r.rentAmount = room.rent;
      toast(`Room ${room.number} booked successfully.`);
      renderRoomBooking();
      renderResidentDashboard();
    });
  });
}

// ============================================================
// OWNER DASHBOARD
// ============================================================
function renderOwnerDashboard(){
  $('#owner-dash-name').textContent = db.owner.name.split(' ')[0];
  $('#owner-dash-avatar').textContent = initials(db.owner.name);
  $('#owner-resident-count').textContent = db.residents.length;
  $('#owner-open-complaints').textContent = db.complaints.filter(c=>c.status==='open').length;
}

function initOwnerDashboardNav(){
  $('#owner-tile-residents').addEventListener('click', ()=>{ renderOwnerResidents(); showScreen('screen-owner-residents'); });
  $('#owner-tile-rent').addEventListener('click', ()=>{ renderOwnerRent(); showScreen('screen-owner-rent'); });
  $('#owner-tile-attendance').addEventListener('click', ()=>{ renderOwnerAttendance(); showScreen('screen-owner-attendance'); });
  $('#owner-tile-rooms').addEventListener('click', ()=>{ renderOwnerRooms(); showScreen('screen-owner-rooms'); });
  $('#owner-tile-complaints').addEventListener('click', ()=>{ renderOwnerComplaints(); showScreen('screen-owner-complaints'); });
  $('#owner-tile-documents').addEventListener('click', ()=>{ renderOwnerDocuments(); showScreen('screen-owner-documents'); });
  $('#owner-tile-visitors').addEventListener('click', ()=>{ renderOwnerVisitors(); showScreen('screen-owner-visitors'); });
}

// ---- Residents (owner) ----
function renderOwnerResidents(){
  const wrap = $('#owner-residents-list');
  if(db.residents.length === 0){
    wrap.innerHTML = emptyState('residents','No residents yet','New sign-ups will appear here.');
    return;
  }
  wrap.innerHTML = db.residents.map(r => `
    <div class="list-row">
      <div class="list-avatar">${initials(r.name)}</div>
      <div class="list-main"><strong>${r.name}</strong><span>Room ${r.room} · ${r.phone}</span></div>
      <div class="list-side"><span class="badge ${r.rentStatus==='paid' ? 'badge-success' : 'badge-warning'}">${r.rentStatus==='paid' ? 'Rent paid' : 'Rent due'}</span></div>
    </div>
  `).join('');
}

// ---- Rent (owner) ----
function renderOwnerRent(){
  const wrap = $('#owner-rent-list');
  const totalDue = db.residents.filter(r=>r.rentStatus!=='paid').reduce((s,r)=>s+r.rentAmount,0);
  const collected = db.residents.filter(r=>r.rentStatus==='paid').reduce((s,r)=>s+r.rentAmount,0);

  wrap.innerHTML = `
    <div class="stat-row">
      <div class="stat-box"><strong>₹${collected.toLocaleString('en-IN')}</strong><span>Collected</span></div>
      <div class="stat-box"><strong>₹${totalDue.toLocaleString('en-IN')}</strong><span>Pending</span></div>
    </div>
    <div class="section-title">All residents</div>
  ` + db.residents.map(r => `
    <div class="list-row">
      <div class="list-avatar">${initials(r.name)}</div>
      <div class="list-main"><strong>${r.name}</strong><span>₹${r.rentAmount.toLocaleString('en-IN')} · Room ${r.room}</span></div>
      <div class="list-side">
        <button class="btn ${r.rentStatus==='paid' ? 'btn-outline' : 'btn-primary'}" style="padding:8px 12px;font-size:12px;" data-toggle-rent="${r.id}">
          ${r.rentStatus==='paid' ? 'Paid' : 'Mark paid'}
        </button>
      </div>
    </div>
  `).join('');

  $all('[data-toggle-rent]', wrap).forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const res = db.residents.find(r=>r.id===btn.dataset.toggleRent);
      if(res.rentStatus !== 'paid'){
        res.rentStatus = 'paid';
        toast(`Marked ${res.name.split(' ')[0]}'s rent as paid.`);
        renderOwnerRent();
        renderOwnerDashboard();
      }
    });
  });
}

// ---- Attendance (owner, roll-up view) ----
function renderOwnerAttendance(){
  const wrap = $('#owner-attendance-list');
  wrap.innerHTML = db.residents.map(r=>{
    const presentCount = Object.values(r.attendance).filter(v=>v==='present').length || 26;
    return `
    <div class="list-row">
      <div class="list-avatar">${initials(r.name)}</div>
      <div class="list-main"><strong>${r.name}</strong><span>Room ${r.room}</span></div>
      <div class="list-side"><span class="badge badge-sky">${presentCount}/30 days</span></div>
    </div>`;
  }).join('');
}

// ---- Rooms (owner) ----
function renderOwnerRooms(){
  const wrap = $('#owner-rooms-list');
  wrap.innerHTML = db.rooms.map(room=>{
    const full = room.occupied >= room.capacity;
    return `
    <div class="list-row">
      <div class="list-avatar">${room.number.split('-')[0]}</div>
      <div class="list-main"><strong>Room ${room.number} · ${room.type}</strong><span>₹${room.rent.toLocaleString('en-IN')}/month</span></div>
      <div class="list-side"><span class="badge ${full ? 'badge-danger' : 'badge-success'}">${room.occupied}/${room.capacity} occupied</span></div>
    </div>`;
  }).join('');
}

function initAddRoomForm(){
  $('#add-room-form').addEventListener('submit', (e)=>{
    e.preventDefault();
    const number = $('#new-room-number').value.trim();
    const type = $('#new-room-type').value.trim();
    const capacity = parseInt($('#new-room-capacity').value, 10);
    const rent = parseInt($('#new-room-rent').value, 10);
    if(!number || !type || !capacity || !rent){
      toast('Please fill in every room detail.');
      return;
    }
    if(db.rooms.some(r=>r.number===number)){
      toast('A room with that number already exists.');
      return;
    }
    db.rooms.push({ number, type, capacity, occupied:0, rent });
    toast(`Room ${number} added.`);
    e.target.reset();
    closeModal();
    renderOwnerRooms();
  });
}

// ---- Complaints (owner) ----
function renderOwnerComplaints(){
  const wrap = $('#owner-complaints-list');
  const sorted = db.complaints.slice().reverse();
  if(sorted.length === 0){
    wrap.innerHTML = emptyState('complaint','No complaints filed','Resident complaints will show up here.');
    return;
  }
  wrap.innerHTML = sorted.map(c => `
    <div class="list-row">
      <div class="list-avatar">${initials(c.residentName)}</div>
      <div class="list-main"><strong>${c.category} · ${c.residentName}</strong><span>${c.text}</span></div>
      <div class="list-side">
        <button class="btn ${c.status==='open' ? 'btn-primary' : 'btn-outline'}" style="padding:8px 12px;font-size:12px;" data-resolve="${c.id}" ${c.status!=='open' ? 'disabled style="opacity:.5"' : ''}>
          ${c.status==='open' ? 'Resolve' : 'Resolved'}
        </button>
      </div>
    </div>
  `).join('');

  $all('[data-resolve]', wrap).forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const c = db.complaints.find(cm=>cm.id===btn.dataset.resolve);
      c.status = 'resolved';
      toast('Marked as resolved.');
      renderOwnerComplaints();
      renderOwnerDashboard();
    });
  });
}

// ---- Documents (owner) ----
function renderOwnerDocuments(){
  const wrap = $('#owner-documents-list');
  wrap.innerHTML = db.residents.map(r=>`
    <div class="list-row">
      <div class="list-avatar">${initials(r.name)}</div>
      <div class="list-main"><strong>${r.name}</strong><span>Aadhaar: ${r.aadhaar} · Photo: ${r.photo}</span></div>
      <div class="list-side"><span class="badge badge-sky">2 files</span></div>
    </div>
  `).join('');
}

// ---- Visitors (owner) ----
function renderOwnerVisitors(){
  const wrap = $('#owner-visitors-list');
  if(db.visitors.length === 0){
    wrap.innerHTML = emptyState('visitor','No visitors logged','Entries added at the gate will appear here.');
    return;
  }
  wrap.innerHTML = db.visitors.slice().reverse().map(v => `
    <div class="list-row">
      <div class="list-avatar">${initials(v.name)}</div>
      <div class="list-main"><strong>${v.name}</strong><span>To meet ${v.toMeet} · ${v.purpose}</span></div>
      <div class="list-side"><span class="badge badge-sky">${v.time}</span></div>
    </div>
  `).join('');
}

function initAddVisitorForm(){
  $('#add-visitor-form').addEventListener('submit', (e)=>{
    e.preventDefault();
    const name = $('#visitor-name').value.trim();
    const toMeet = $('#visitor-to-meet').value.trim();
    const phone = $('#visitor-phone').value.trim();
    const purpose = $('#visitor-purpose').value.trim();
    if(!name || !toMeet || !phone || !purpose){
      toast('Please fill in all visitor details.');
      return;
    }
    db.visitors.push({ name, toMeet, phone, purpose, date:'Today', time: new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}) });
    toast('Visitor entry logged.');
    e.target.reset();
    closeModal();
    renderOwnerVisitors();
  });
}

// ============================================================
// small shared UI helpers
// ============================================================
function emptyState(iconName, title, sub){
  return `<div class="empty-state">
    <div class="e-icon">${icon(iconName)}</div>
    <strong>${title}</strong>
    <span>${sub}</span>
  </div>`;
}

function icon(name){
  const icons = {
    dot: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4" fill="currentColor"/></svg>`,
    complaint: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 9v4m0 4h.01M10.29 3.86l-8.18 14.16A1 1 0 0 0 3 19.5h18a1 1 0 0 0 .89-1.48L13.71 3.86a1 1 0 0 0-1.42 0z"/></svg>`,
    residents: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="3.2"/><path d="M5 20c0-3.3 3.1-6 7-6s7 2.7 7 6"/></svg>`,
    visitor: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19V6a2 2 0 0 1 2-2h9l5 5v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M9 12h6M9 16h4"/></svg>`
  };
  return icons[name] || icons.dot;
}

// modal sheet used for "add room" / "log visitor"
function openModal(id){ $(`#${id}`).classList.add('show'); }
function closeModal(){ $all('.modal-backdrop').forEach(m=>m.classList.remove('show')); }

function initModals(){
  $all('[data-open-modal]').forEach(btn=>{
    btn.addEventListener('click', ()=> openModal(btn.dataset.openModal));
  });
  $all('[data-close-modal]').forEach(btn=>{
    btn.addEventListener('click', closeModal);
  });
  $all('.modal-backdrop').forEach(m=>{
    m.addEventListener('click', (e)=>{ if(e.target === m) closeModal(); });
  });
}

// ============================================================
// bootstrap
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  initSplash();
  initAuthTabs();
  initResidentSignup();
  initResidentLogin();
  initOwnerAuth();
  initLogout();
  initResidentDashboardNav();
  initComplaintForm();
  initOwnerDashboardNav();
  initAddRoomForm();
  initAddVisitorForm();
  initModals();
  showScreen('screen-splash');
});
