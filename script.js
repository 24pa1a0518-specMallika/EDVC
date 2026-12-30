const API = window.NESTEASE_API_URL || '/api';
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
let me = null;
let selectedComplaintCategory = null;

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && options.body) headers.set('Content-Type', 'application/json');
  headers.set('X-Requested-With', 'NestEase');
  const response = await fetch(`${API}${path}`, {
    credentials: 'include',
    ...options,
    headers
  });
  const body = await response.json().catch(() => ({ error: 'Invalid server response' }));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove('show'), 2600);
}
function showScreen(id) {
  $$('.screen').forEach(screen => screen.classList.remove('active'));
  $(`#${id}`).classList.add('active');
  $('#app').scrollTop = 0;
  const body = $(`#${id} .body-scroll`);
  if (body) body.scrollTop = 0;
}
function initials(name) {
  return name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function formatDate(value) {
  return value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
}
function formatTime(value) {
  return value ? new Date(value).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';
}
function setAuthTab(who, mode) {
  $$(`#screen-${who}-auth .auth-tab`).forEach(tab => tab.classList.toggle('active', tab.dataset.mode === mode));
  $(`#${who}-login-form`).style.display = mode === 'login' ? 'block' : 'none';
  $(`#${who}-signup-form`).style.display = mode === 'signup' ? 'block' : 'none';
}
function requireRole(role) {
  if (!me || me.role !== role) {
    showScreen('screen-splash');
    return false;
  }
  return true;
}
function openModal(id) { $(`#${id}`).classList.add('show'); }
function closeModal() { $$('.modal-backdrop').forEach(modal => modal.classList.remove('show')); }
function emptyState(title, sub) {
  return `<div class="empty-state"><div class="e-icon">•</div><strong>${escapeHtml(title)}</strong><span>${escapeHtml(sub)}</span></div>`;
}

async function loadMe() {
  try {
    me = await api('/me');
    if (me.role === 'resident') {
      await renderResidentDashboard();
      showScreen('screen-resident-dashboard');
    } else {
      await renderOwnerDashboard();
      showScreen('screen-owner-dashboard');
    }
  } catch {
    me = null;
    showScreen('screen-splash');
  }
}

async function loadProperties() {
  const select = $('#signup-property');
  const submitButton = $('#resident-signup-form button[type="submit"]');
  select.disabled = true;
  submitButton.disabled = true;
  select.innerHTML = '<option value="">Loading PGs / Hostels...</option>';
  try {
    const properties = await api('/properties');
    select.innerHTML = properties.length
      ? '<option value="">Select a PG / Hostel</option>' + properties.map(property =>
        `<option value="${property.id}">${escapeHtml(property.name)} — ${escapeHtml(property.location)}</option>`
      ).join('')
      : '<option value="">No PG / Hostel has registered yet</option>';
    select.disabled = false;
    await loadRoomTypes();
  } catch (error) {
    select.innerHTML = '<option value="">Could not load PGs / Hostels</option>';
    $('#signup-room-type').innerHTML = '<option value="">Select a PG / Hostel first</option>';
    toast(error.message);
  }
}
async function loadRoomTypes() {
  const propertyId = $('#signup-property').value;
  const select = $('#signup-room-type');
  const submitButton = $('#resident-signup-form button[type="submit"]');
  submitButton.disabled = true;
  if (!propertyId) {
    select.innerHTML = '<option value="">Select a PG / Hostel first</option>';
    select.disabled = true;
    return;
  }
  select.disabled = true;
  select.innerHTML = '<option value="">Loading room types...</option>';
  try {
    const rooms = await api(`/rooms/available?propertyId=${encodeURIComponent(propertyId)}`);
    const types = [...new Set(rooms.map(room => room.type))];
    select.innerHTML = types.length
      ? '<option value="">Select a preferred room type</option>' + types.map(type =>
        `<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`
      ).join('')
      : '<option value="">No available room types at this PG / Hostel</option>';
    select.disabled = false;
    submitButton.disabled = !types.length;
  } catch (error) {
    select.innerHTML = '<option value="">Could not load room types</option>';
    toast(error.message);
  }
}

async function residentSignup(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const propertyId = $('#signup-property').value;
  const roomType = $('#signup-room-type').value;
  if (!propertyId || !roomType) {
    toast('Select a PG / Hostel and an available room type.');
    return;
  }
  const data = new FormData();
  data.set('name', $('#signup-name').value.trim());
  data.set('father', $('#signup-father').value.trim());
  data.set('phone', $('#signup-phone').value.trim());
  data.set('password', $('#signup-password').value);
  data.set('propertyId', propertyId);
  data.set('roomType', roomType);
  const aadhaar = $('#aadhaar-upload').files[0];
  const photo = $('#photo-upload').files[0];
  if (aadhaar) data.set('aadhaar', aadhaar);
  if (photo) data.set('photo', photo);
  try {
    await api('/auth/register/resident', { method: 'POST', body: data });
    form.reset();
    await loadMe();
    toast('Account created and room allocated.');
  } catch (error) { toast(error.message); }
}
async function ownerSignup(event) {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api('/auth/register/owner', {
      method: 'POST',
      body: JSON.stringify({
        name: $('#owner-signup-name').value.trim(),
        father: $('#owner-signup-father').value.trim(),
        phone: $('#owner-signup-phone').value.trim(),
        location: $('#owner-signup-location').value.trim(),
        password: $('#owner-signup-password').value
      })
    });
    form.reset();
    await loadMe();
    toast('Owner account and property created.');
  } catch (error) { toast(error.message); }
}
async function login(event, role) {
  event.preventDefault();
  const phone = role === 'resident' ? $('#login-phone').value : $('#owner-login-phone').value;
  const password = role === 'resident' ? $('#login-password').value : $('#owner-login-password').value;
  try {
    const result = await api('/auth/login', { method: 'POST', body: JSON.stringify({ phone, password }) });
    if (result.role !== role) throw new Error(`This account is registered as ${result.role}.`);
    event.currentTarget.reset();
    await loadMe();
    toast(`Welcome back, ${result.user.name.split(' ')[0]}!`);
  } catch (error) { toast(error.message); }
}
async function logout() {
  try {
    await api('/auth/logout', { method: 'POST', body: '{}' });
  } catch (error) {
    toast(error.message);
  }
  me = null;
  showScreen('screen-splash');
  toast('Logged out.');
}

async function renderResidentDashboard() {
  if (!requireRole('resident')) return;
  const dashboard = await api('/resident/dashboard');
  $('#resident-dash-name').textContent = me.user.name.split(' ')[0];
  $('#resident-room-value').textContent = dashboard.room ? dashboard.room.number : 'No room assigned';
  $('#resident-rent-pill').textContent = dashboard.rent.status === 'paid' ? 'Rent paid' : 'Rent due';
  $('#resident-rent-pill').parentElement.style.opacity = 1;
  me.dashboard = dashboard;
}
async function renderRentDetails() {
  if (!requireRole('resident')) return;
  const dashboard = me.dashboard || await api('/resident/dashboard');
  const wrap = $('#rent-details-content');
  wrap.innerHTML = `
    <div class="status-banner"><div><div class="label">Monthly rent · ${escapeHtml(dashboard.room?.type || '')}</div><div class="value">₹${Number(dashboard.rent.amount).toLocaleString('en-IN')}</div></div><div class="pill">${dashboard.rent.status === 'paid' ? 'Paid' : 'Due'}</div></div>
    <div style="margin-top:20px;"><button class="btn btn-primary btn-block" id="pay-rent-btn" ${dashboard.rent.status === 'paid' ? 'disabled' : ''}>${dashboard.rent.status === 'paid' ? 'Rent already paid' : `Pay ₹${Number(dashboard.rent.amount).toLocaleString('en-IN')} now`}</button></div>`;
  $('#pay-rent-btn').addEventListener('click', async () => {
    try {
      await api('/resident/rent/pay', { method: 'POST', body: '{}' });
      await renderResidentDashboard(); await renderRentDetails(); toast('Rent marked paid.');
    } catch (error) { toast(error.message); }
  });
}
async function renderAttendance() {
  if (!requireRole('resident')) return;
  const dashboard = me.dashboard || await api('/resident/dashboard');
  const present = dashboard.attendance.filter(a => a.status === 'present').length;
  const absent = dashboard.attendance.filter(a => a.status === 'absent').length;
  $('#attendance-content').innerHTML = `
    <div class="stat-row"><div class="stat-box"><strong>${present}</strong><span>Days present</span></div><div class="stat-box"><strong>${absent}</strong><span>Days absent</span></div></div>
    <div class="section-title">Recorded days</div>
    ${dashboard.attendance.map(a => `<div class="list-row"><div class="list-main"><strong>${formatDate(a.date)}</strong><span>${a.status}</span></div><div class="list-side"><span class="badge ${a.status === 'present' ? 'badge-success' : 'badge-danger'}">${a.status}</span></div></div>`).join('') || emptyState('No attendance yet', 'Your recorded days will appear here.')}
    <button class="btn btn-primary btn-block" id="mark-present-btn" style="margin-top:22px;">Mark today present</button>`;
  $('#mark-present-btn').addEventListener('click', async () => {
    try {
      await api('/resident/attendance', { method: 'POST', body: '{}' });
      await renderResidentDashboard(); await renderAttendance(); toast('Marked present for today.');
    } catch (error) { toast(error.message); }
  });
}
async function renderOwnerDetails() {
  if (!requireRole('resident')) return;
  const dashboard = me.dashboard || await api('/resident/dashboard');
  const owner = dashboard.owner;
  $('#owner-details-content').innerHTML = owner ? `
    <div class="panel" style="text-align:center;"><div class="list-avatar" style="width:64px;height:64px;border-radius:20px;font-size:22px;margin:0 auto 14px;">${initials(owner.name)}</div><h3>${escapeHtml(owner.name)}</h3><span>PG / Hostel Owner</span></div>
    <div class="list-block" style="padding:0;"><div class="list-row"><div class="list-main"><strong>Father's name</strong><span>${escapeHtml(owner.father)}</span></div></div><div class="list-row"><div class="list-main"><strong>Phone</strong><span>${escapeHtml(owner.phone)}</span></div></div><div class="list-row"><div class="list-main"><strong>Location</strong><span>${escapeHtml(owner.location)}</span></div></div></div>
    <a class="btn btn-outline btn-block" style="margin-top:20px;" href="tel:${escapeHtml(owner.phone)}">Call owner</a>` : emptyState('Owner unavailable', 'No owner is linked to this property.');
}
async function renderComplaints() {
  if (!requireRole('resident')) return;
  const dashboard = me.dashboard || await api('/resident/dashboard');
  const categories = ['Electrical', 'Plumbing', 'Water Supply', 'Wi-Fi / Internet', 'Housekeeping', 'Food / Mess', 'Security', 'Furniture', 'Other'];
  $('#complaint-categories').innerHTML = categories.map(category => `<div class="chip" data-cat="${escapeHtml(category)}">${escapeHtml(category)}</div>`).join('');
  $$('.chip', $('#complaint-categories')).forEach(chip => chip.addEventListener('click', () => {
    $$('.chip', $('#complaint-categories')).forEach(item => item.classList.remove('active'));
    chip.classList.add('active'); selectedComplaintCategory = chip.dataset.cat;
  }));
  $('#my-complaints-list').innerHTML = dashboard.complaints.map(c =>
    `<div class="list-row"><div class="list-main"><strong>${escapeHtml(c.category)}</strong><span>${escapeHtml(c.text)}</span></div><div class="list-side"><span class="badge ${c.status === 'open' ? 'badge-warning' : 'badge-success'}">${c.status}</span></div></div>`
  ).join('') || emptyState('No complaints yet', 'Anything you raise will appear here.');
}
async function submitComplaint() {
  const text = $('#complaint-text').value.trim();
  if (!selectedComplaintCategory || !text) return toast('Choose a category and describe the issue.');
  try {
    await api('/resident/complaints', { method: 'POST', body: JSON.stringify({ category: selectedComplaintCategory, text }) });
    $('#complaint-text').value = ''; await renderResidentDashboard(); await renderComplaints(); toast('Complaint submitted.');
  } catch (error) { toast(error.message); }
}
async function renderRoomBooking() {
  if (!requireRole('resident')) return;
  const propertyId = me.property.id;
  const rooms = await api(`/rooms/available?propertyId=${encodeURIComponent(propertyId)}`);
  $('#room-booking-list').innerHTML = rooms.map(room =>
    `<div class="list-row"><div class="list-avatar">${escapeHtml(room.number.split('-')[0])}</div><div class="list-main"><strong>Room ${escapeHtml(room.number)} · ${escapeHtml(room.type)}</strong><span>₹${Number(room.rent).toLocaleString('en-IN')}/month · ${room.available} beds free</span></div><div class="list-side"><button class="btn btn-primary" style="padding:9px 14px;" data-book="${room.id}">Book</button></div></div>`
  ).join('') || emptyState('No rooms available', 'No rooms are currently available at your property.');
  $$('[data-book]', $('#room-booking-list')).forEach(button => button.addEventListener('click', async () => {
    try {
      await api('/resident/room/book', { method: 'POST', body: JSON.stringify({ roomId: button.dataset.book }) });
      await loadMe(); await renderRoomBooking(); toast('Room changed successfully.');
    } catch (error) { toast(error.message); }
  }));
}

async function renderOwnerDashboard() {
  if (!requireRole('owner')) return;
  const dashboard = await api('/owner/dashboard');
  me.dashboard = dashboard;
  $('#owner-dash-name').textContent = me.user.name.split(' ')[0];
  $('#owner-resident-count').textContent = dashboard.residents.length;
  $('#owner-open-complaints').textContent = dashboard.complaints.filter(c => c.status === 'open').length;
}
async function renderOwnerResidents() {
  const dashboard = me.dashboard || await api('/owner/dashboard');
  const roomMap = new Map(dashboard.rooms.map(room => [room.id, room.number]));
  $('#owner-residents-list').innerHTML = dashboard.residents.map(r =>
    `<div class="list-row"><div class="list-avatar">${initials(r.name)}</div><div class="list-main"><strong>${escapeHtml(r.name)}</strong><span>Room ${escapeHtml(roomMap.get(r.roomId) || 'Unassigned')} · ${escapeHtml(r.phone)}</span></div><div class="list-side"><span class="badge ${r.rentStatus === 'paid' ? 'badge-success' : 'badge-warning'}">${r.rentStatus === 'paid' ? 'Rent paid' : 'Rent due'}</span></div></div>`
  ).join('') || emptyState('No residents yet', 'Registered residents will appear here.');
}
async function renderOwnerRent() {
  const dashboard = me.dashboard || await api('/owner/dashboard');
  const collected = dashboard.residents.filter(r => r.rentStatus === 'paid').reduce((sum, r) => sum + r.rentAmount, 0);
  const pending = dashboard.residents.filter(r => r.rentStatus !== 'paid').reduce((sum, r) => sum + r.rentAmount, 0);
  $('#owner-rent-list').innerHTML = `<div class="stat-row"><div class="stat-box"><strong>₹${collected.toLocaleString('en-IN')}</strong><span>Collected</span></div><div class="stat-box"><strong>₹${pending.toLocaleString('en-IN')}</strong><span>Pending</span></div></div>` +
    dashboard.residents.map(r => `<div class="list-row"><div class="list-avatar">${initials(r.name)}</div><div class="list-main"><strong>${escapeHtml(r.name)}</strong><span>₹${Number(r.rentAmount).toLocaleString('en-IN')}</span></div><div class="list-side"><button class="btn ${r.rentStatus === 'paid' ? 'btn-outline' : 'btn-primary'}" data-rent="${r.id}" data-status="${r.rentStatus === 'paid' ? 'pending' : 'paid'}">${r.rentStatus === 'paid' ? 'Mark due' : 'Mark paid'}</button></div></div>`).join('');
  $$('[data-rent]', $('#owner-rent-list')).forEach(button => button.addEventListener('click', async () => {
    try {
      await api(`/owner/residents/${button.dataset.rent}/rent`, { method: 'PATCH', body: JSON.stringify({ status: button.dataset.status }) });
      await renderOwnerDashboard(); await renderOwnerRent(); toast('Rent status updated.');
    } catch (error) { toast(error.message); }
  }));
}
async function renderOwnerAttendance() {
  const dashboard = me.dashboard || await api('/owner/dashboard');
  const residentSelect = $('#attendance-resident');
  residentSelect.innerHTML = dashboard.residents.map(r => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('');
  $('#attendance-date').value = new Date().toISOString().slice(0, 10);
  $('#owner-attendance-list').innerHTML = dashboard.residents.map(r => {
    const records = dashboard.attendance.filter(a => a.residentId === r.id);
    const present = records.filter(a => a.status === 'present').length;
    return `<div class="list-row"><div class="list-avatar">${initials(r.name)}</div><div class="list-main"><strong>${escapeHtml(r.name)}</strong><span>${present} present records</span></div></div>`;
  }).join('') || emptyState('No residents', 'Add residents before recording attendance.');
}
async function markAttendance() {
  const residentId = $('#attendance-resident').value;
  const date = $('#attendance-date').value;
  const status = $('#attendance-status').value;
  try {
    await api('/owner/attendance', { method: 'POST', body: JSON.stringify({ residentId, date, status }) });
    await renderOwnerDashboard(); await renderOwnerAttendance(); toast('Attendance saved.');
  } catch (error) { toast(error.message); }
}
async function renderOwnerRooms() {
  const dashboard = me.dashboard || await api('/owner/dashboard');
  $('#owner-rooms-list').innerHTML = dashboard.rooms.map(room =>
    `<div class="list-row"><div class="list-avatar">${escapeHtml(room.number.split('-')[0])}</div><div class="list-main"><strong>Room ${escapeHtml(room.number)} · ${escapeHtml(room.type)}</strong><span>₹${Number(room.rent).toLocaleString('en-IN')}/month</span></div><div class="list-side"><span class="badge ${room.occupied >= room.capacity ? 'badge-danger' : 'badge-success'}">${room.occupied}/${room.capacity} occupied</span></div></div>`
  ).join('') || emptyState('No rooms', 'Add a room to start accepting residents.');
}
async function addRoom(event) {
  event.preventDefault();
  try {
    await api('/owner/rooms', { method: 'POST', body: JSON.stringify({ number: $('#new-room-number').value.trim(), type: $('#new-room-type').value.trim(), capacity: Number($('#new-room-capacity').value), rent: Number($('#new-room-rent').value) }) });
    event.currentTarget.reset(); closeModal(); await renderOwnerDashboard(); await renderOwnerRooms(); toast('Room added.');
  } catch (error) { toast(error.message); }
}
async function renderOwnerComplaints() {
  const dashboard = me.dashboard || await api('/owner/dashboard');
  $('#owner-complaints-list').innerHTML = dashboard.complaints.map(c =>
    `<div class="list-row"><div class="list-avatar">${initials(c.residentName)}</div><div class="list-main"><strong>${escapeHtml(c.category)} · ${escapeHtml(c.residentName)}</strong><span>${escapeHtml(c.text)}</span></div><div class="list-side"><button class="btn ${c.status === 'open' ? 'btn-primary' : 'btn-outline'}" data-resolve="${c.id}" ${c.status !== 'open' ? 'disabled' : ''}>${c.status === 'open' ? 'Resolve' : 'Resolved'}</button></div></div>`
  ).join('') || emptyState('No complaints', 'Resident complaints will appear here.');
  $$('[data-resolve]', $('#owner-complaints-list')).forEach(button => button.addEventListener('click', async () => {
    try {
      await api(`/owner/complaints/${button.dataset.resolve}/resolve`, { method: 'PATCH', body: '{}' });
      await renderOwnerDashboard(); await renderOwnerComplaints(); toast('Complaint resolved.');
    } catch (error) { toast(error.message); }
  }));
}
async function renderOwnerDocuments() {
  const dashboard = me.dashboard || await api('/owner/dashboard');
  $('#owner-documents-list').innerHTML = dashboard.residents.map(r =>
    `<div class="list-row"><div class="list-avatar">${initials(r.name)}</div><div class="list-main"><strong>${escapeHtml(r.name)}</strong><span>${r.aadhaarUrl ? 'Aadhaar uploaded' : 'Aadhaar not uploaded'} · ${r.photoUrl ? 'Photo uploaded' : 'Photo not uploaded'}</span></div><div class="list-side">${r.aadhaarUrl ? `<a class="btn btn-outline" href="${API.replace(/\/api$/, '')}${r.aadhaarUrl}" target="_blank">Aadhaar</a>` : ''}${r.photoUrl ? ` <a class="btn btn-outline" href="${API.replace(/\/api$/, '')}${r.photoUrl}" target="_blank">Photo</a>` : ''}</div></div>`
  ).join('') || emptyState('No documents', 'Resident documents will appear here.');
}
async function renderOwnerVisitors() {
  const dashboard = me.dashboard || await api('/owner/dashboard');
  $('#owner-visitors-list').innerHTML = dashboard.visitors.map(v =>
    `<div class="list-row"><div class="list-avatar">${initials(v.name)}</div><div class="list-main"><strong>${escapeHtml(v.name)}</strong><span>To meet ${escapeHtml(v.toMeet)} · ${escapeHtml(v.purpose)}</span></div><div class="list-side"><span class="badge badge-sky">${formatTime(v.entryAt)}</span></div></div>`
  ).join('') || emptyState('No visitors logged', 'Visitor entries will appear here.');
}
async function addVisitor(event) {
  event.preventDefault();
  try {
    await api('/owner/visitors', { method: 'POST', body: JSON.stringify({ name: $('#visitor-name').value.trim(), phone: $('#visitor-phone').value.trim(), toMeet: $('#visitor-to-meet').value.trim(), purpose: $('#visitor-purpose').value.trim() }) });
    event.currentTarget.reset(); closeModal(); await renderOwnerDashboard(); await renderOwnerVisitors(); toast('Visitor logged.');
  } catch (error) { toast(error.message); }
}

function bindNavigation() {
  $('#choose-resident').addEventListener('click', () => { showScreen('screen-resident-auth'); setAuthTab('resident', 'login'); });
  $('#choose-owner').addEventListener('click', () => { showScreen('screen-owner-auth'); setAuthTab('owner', 'login'); });
  $$('.auth-tab').forEach(tab => tab.addEventListener('click', () => {
    const who = tab.closest('.screen').id.includes('resident') ? 'resident' : 'owner';
    setAuthTab(who, tab.dataset.mode);
  }));
  $$('[data-back]').forEach(button => button.addEventListener('click', () => showScreen(button.dataset.back)));
  $$('[data-logout]').forEach(button => button.addEventListener('click', logout));
  $('#tile-rent').addEventListener('click', async () => { await renderRentDetails(); showScreen('screen-rent-details'); });
  $('#tile-attendance').addEventListener('click', async () => { await renderAttendance(); showScreen('screen-attendance'); });
  $('#tile-owner-details').addEventListener('click', async () => { await renderOwnerDetails(); showScreen('screen-owner-details'); });
  $('#tile-complaints').addEventListener('click', async () => { await renderComplaints(); showScreen('screen-complaints-resident'); });
  $('#tile-room-booking').addEventListener('click', async () => { await renderRoomBooking(); showScreen('screen-room-booking'); });
  $('#owner-tile-residents').addEventListener('click', async () => { await renderOwnerResidents(); showScreen('screen-owner-residents'); });
  $('#owner-tile-rent').addEventListener('click', async () => { await renderOwnerRent(); showScreen('screen-owner-rent'); });
  $('#owner-tile-attendance').addEventListener('click', async () => { await renderOwnerAttendance(); showScreen('screen-owner-attendance'); });
  $('#owner-tile-rooms').addEventListener('click', async () => { await renderOwnerRooms(); showScreen('screen-owner-rooms'); });
  $('#owner-tile-complaints').addEventListener('click', async () => { await renderOwnerComplaints(); showScreen('screen-owner-complaints'); });
  $('#owner-tile-documents').addEventListener('click', async () => { await renderOwnerDocuments(); showScreen('screen-owner-documents'); });
  $('#owner-tile-visitors').addEventListener('click', async () => { await renderOwnerVisitors(); showScreen('screen-owner-visitors'); });
  $$('[data-open-modal]').forEach(button => button.addEventListener('click', () => openModal(button.dataset.openModal)));
  $$('[data-close-modal]').forEach(button => button.addEventListener('click', closeModal));
  $$('.modal-backdrop').forEach(modal => modal.addEventListener('click', event => { if (event.target === modal) closeModal(); }));
}

document.addEventListener('DOMContentLoaded', async () => {
  bindNavigation();
  $('#resident-signup-form').addEventListener('submit', residentSignup);
  $('#owner-signup-form').addEventListener('submit', ownerSignup);
  $('#resident-login-form').addEventListener('submit', event => login(event, 'resident'));
  $('#owner-login-form').addEventListener('submit', event => login(event, 'owner'));
  $('#submit-complaint-btn').addEventListener('click', submitComplaint);
  $('#add-room-form').addEventListener('submit', addRoom);
  $('#add-visitor-form').addEventListener('submit', addVisitor);
  $('#mark-attendance-btn').addEventListener('click', markAttendance);
  $('#signup-property').addEventListener('change', loadRoomTypes);
  $('#signup-room-type').addEventListener('change', () => {
    const submitButton = $('#resident-signup-form button[type="submit"]');
    submitButton.disabled = !$('#signup-room-type').value;
  });
  $('#aadhaar-upload').addEventListener('change', event => $('#aadhaar-filename').textContent = event.target.files[0]?.name || 'Tap to upload (PDF or image)');
  $('#photo-upload').addEventListener('change', event => $('#photo-filename').textContent = event.target.files[0]?.name || 'Tap to upload (image)');
  try { await loadProperties(); } catch (error) { toast('API unavailable. Check deployment configuration.'); }
  await loadMe();
});
