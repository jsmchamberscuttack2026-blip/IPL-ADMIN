const RAW = `Virat Kohli,BAT,India,200,95;Rohit Sharma,BAT,India,200,90;Shubman Gill,BAT,India,200,91;Yashasvi Jaiswal,BAT,India,200,90;Suryakumar Yadav,BAT,India,200,90;Shreyas Iyer,BAT,India,200,89;Ruturaj Gaikwad,BAT,India,200,85;Rinku Singh,BAT,India,100,81;Tilak Varma,BAT,India,150,85;Travis Head,BAT,Australia,200,90;David Miller,BAT,South Africa,150,82;Harry Brook,BAT,England,200,81;Devon Conway,BAT,New Zealand,150,81;KL Rahul,WK,India,200,89;Rishabh Pant,WK,India,200,87;Sanju Samson,WK,India,200,88;Ishan Kishan,WK,India,200,85;Jitesh Sharma,WK,India,100,78;Dhruv Jurel,WK,India,100,79;Jos Buttler,WK,England,200,90;Heinrich Klaasen,WK,South Africa,200,91;Nicholas Pooran,WK,West Indies,200,90;Phil Salt,WK,England,200,85;Quinton de Kock,WK,South Africa,100,81;Hardik Pandya,AR,India,200,90;Ravindra Jadeja,AR,India,200,87;Axar Patel,AR,India,200,87;Abhishek Sharma,AR,India,200,91;Washington Sundar,AR,India,150,80;Shivam Dube,AR,India,150,83;Sunil Narine,AR,West Indies,200,90;Andre Russell,AR,West Indies,200,83;Cameron Green,AR,Australia,200,85;Marco Jansen,AR,South Africa,150,83;Sam Curran,AR,England,200,80;Mitchell Marsh,AR,Australia,200,85;Liam Livingstone,AR,England,200,80;Jasprit Bumrah,BOWL,India,200,97;Arshdeep Singh,BOWL,India,200,88;Mohammed Siraj,BOWL,India,200,84;Mohammed Shami,BOWL,India,200,82;Kuldeep Yadav,BOWL,India,200,88;Yuzvendra Chahal,BOWL,India,200,84;Varun Chakaravarthy,BOWL,India,200,89;Ravi Bishnoi,BOWL,India,200,80;Bhuvneshwar Kumar,BOWL,India,200,84;Prasidh Krishna,BOWL,India,150,83;Harshit Rana,BOWL,India,100,79;Rashid Khan,BOWL,Afghanistan,200,91;Noor Ahmad,BOWL,Afghanistan,150,85;Trent Boult,BOWL,New Zealand,200,86;Josh Hazlewood,BOWL,Australia,200,91;Pat Cummins,BOWL,Australia,200,87;Mitchell Starc,BOWL,Australia,200,88;Kagiso Rabada,BOWL,South Africa,200,85;Jofra Archer,BOWL,England,200,85;Matheesha Pathirana,BOWL,Sri Lanka,200,80;Wanindu Hasaranga,BOWL,Sri Lanka,200,79`;

function buildDefaultPlayers() {
  const list = RAW.split(';').map((s, idx) => {
    const [n, role, c, b, r] = s.split(',');
    const m = 20 + (+r % 60);
    return {
      id: idx, n, role, c, base: +b, r: +r, photo: '',
      m,
      runs: role === 'BOWL' ? 120 : Math.floor(+r * m / 3),
      wk: /BOWL|AR/.test(role) ? Math.floor(m * +r / 90) : 0,
      sr: Math.floor(110 + +r / 2)
    };
  });
  return list;
}

const FRANCHISES = [
  'Chennai Super Kings',
  'Delhi Capitals',
  'Gujarat Titans',
  'Kolkata Knight Riders',
  'Lucknow Super Giants',
  'Mumbai Indians',
  'Punjab Kings',
  'Rajasthan Royals',
  'Royal Challengers Bengaluru',
  'Sunrisers Hyderabad'
];

let players = [];
let baskets = { B1: [], B2: [], B3: [] };
let sequence = ['B1', 'B2', 'B3'];
let logos = {};
let usersList = [];
let policyText = 'Your Name, Email ID, User ID, Age, and auction progress are stored securely in the database to run your IPL Auction profile.';
let activeTab = 'players'; // 'players' | 'baskets' | 'logos' | 'users' | 'policy'
let activeBasket = 'B1';
let searchQ = '';
let basketSearchQ = '';
let editingId = null;
let toastMsg = '';
let toastType = 'success';
let toastTimer = null;
let pendingConfirm = null;
let mainGameUrl = 'http://127.0.0.1:5555/';

const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

function showToast(msg, type = 'success') {
  toastMsg = msg;
  toastType = type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastMsg = ''; render(); }, 3000);
  render();
}

function askConfirm(message, onConfirm) {
  pendingConfirm = { message, onConfirm };
  render();
}

function runPendingConfirm(ok) {
  const act = pendingConfirm?.onConfirm;
  pendingConfirm = null;
  render();
  if (ok && act) act();
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  return data;
}

async function loadAdminData() {
  try {
    const [data, usersRes] = await Promise.all([
      api('/api/admin/data'),
      api('/api/admin/users').catch(() => ({ users: [] }))
    ]);
    players = Array.isArray(data.players) && data.players.length ? data.players : buildDefaultPlayers();
    baskets = data.baskets && Object.keys(data.baskets).length ? data.baskets : { B1: [], B2: [], B3: [] };
    sequence = Array.isArray(data.sequence) && data.sequence.length ? data.sequence : Object.keys(baskets);
    logos = data.logos || {};
    usersList = Array.isArray(usersRes.users) ? usersRes.users : [];
    if (data.policy) policyText = data.policy;
    if (data.mainGameUrl) mainGameUrl = data.mainGameUrl;
    if (!sequence.includes(activeBasket)) activeBasket = sequence[0] || 'B1';
  } catch {
    players = buildDefaultPlayers();
  }
  render();
}

function removeUser(userId) {
  askConfirm(`Remove user "${userId}" and their saved game from the database?`, async () => {
    try {
      await api('/api/admin/users/delete', { method: 'POST', body: JSON.stringify({ userId }) });
      usersList = usersList.filter(u => u.user_id !== userId);
      showToast(`Removed user ${userId}`, 'success');
    } catch (e) {
      showToast(e.message, 'error');
    }
  });
}

async function savePlayersToBackend(msg = 'Players saved to Turso DB!') {
  await api('/api/admin/players', { method: 'POST', body: JSON.stringify({ players }) });
  showToast(msg);
}

async function saveBasketsToBackend(msg = 'Basket & sequence saved!') {
  await api('/api/admin/baskets', { method: 'POST', body: JSON.stringify({ baskets, sequence }) });
  showToast(msg);
}

function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const rawUrl = fr.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 200;
          let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/webp', 0.78));
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
}

async function uploadImageFile(file) {
  const dataUrl = await readImageAsDataUrl(file);
  const res = await api('/api/admin/upload', {
    method: 'POST',
    body: JSON.stringify({ filename: file.name, dataUrl })
  });
  return res.url;
}

async function handleRowImageUpload(playerId, input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const url = await uploadImageFile(file);
    const p = players.find(x => x.id === playerId);
    if (p) {
      p.photo = url;
      await savePlayersToBackend(`Uploaded photo for ${p.n}!`);
    }
  } catch (e) {
    showToast(e.message || 'Image upload failed.', 'error');
  }
}

async function addNewPlayer() {
  const n = document.getElementById('npName').value.trim();
  const role = document.getElementById('npRole').value;
  const c = document.getElementById('npCountry').value.trim() || 'India';
  const base = Number(document.getElementById('npBase').value) || 30;
  const r = Number(document.getElementById('npRating').value) || 75;
  const runs = Number(document.getElementById('npRuns').value) || 0;
  const wk = Number(document.getElementById('npWk').value) || 0;
  const file = document.getElementById('npPhoto').files?.[0];

  if (n.length < 2) return showToast('Please enter a player name (2+ characters).', 'error');

  let photo = '';
  if (file) {
    try { photo = await uploadImageFile(file); } catch (e) { return showToast(e.message || 'Image upload failed.', 'error'); }
  }

  const nextId = players.reduce((m, p) => Math.max(m, p.id), -1) + 1;
  players.unshift({
    id: nextId, n, role, c, base, r, photo,
    m: 20, runs, wk, sr: Math.floor(110 + r / 2)
  });
  await savePlayersToBackend(`Added ${n} & saved!`);
}

async function saveEditedPlayer(playerId) {
  const p = players.find(x => x.id === playerId);
  if (!p) return;
  p.n = document.getElementById('edName').value.trim() || p.n;
  p.role = document.getElementById('edRole').value;
  p.c = document.getElementById('edCountry').value.trim() || p.c;
  p.base = Number(document.getElementById('edBase').value) || p.base;
  p.r = Number(document.getElementById('edRating').value) || p.r;
  p.runs = Number(document.getElementById('edRuns').value) || 0;
  p.wk = Number(document.getElementById('edWk').value) || 0;
  editingId = null;
  await savePlayersToBackend(`Updated ${p.n}!`);
}

function findPlayerBasket(playerId) {
  const keys = Array.from(new Set([...sequence, ...Object.keys(baskets)]));
  return keys.find(b => (baskets[b] || []).includes(playerId)) || null;
}

function addPlayerToBasket(playerId) {
  const existingBasket = findPlayerBasket(playerId);
  if (existingBasket) {
    return showToast(`Player is already selected in ${existingBasket}`, 'error');
  }
  const list = baskets[activeBasket] || (baskets[activeBasket] = []);
  if (list.length >= 15) return showToast(`${activeBasket} already has 15 players (max 15 per basket).`, 'error');
  list.push(playerId);
  render();
}

function removePlayerFromBasket(playerId) {
  baskets[activeBasket] = (baskets[activeBasket] || []).filter(id => id !== playerId);
  render();
}

function addNewBasket() {
  let num = sequence.length + 1;
  while (baskets['B' + num]) num++;
  const name = 'B' + num;
  baskets[name] = [];
  sequence.push(name);
  activeBasket = name;
  render();
}

function moveBasket(idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= sequence.length) return;
  const tmp = sequence[idx];
  sequence[idx] = sequence[target];
  sequence[target] = tmp;
  render();
}

function downloadAllPlayersPDF() {
  const rowsHtml = players.map((p, idx) => {
    const b = findPlayerBasket(p.id) || 'Unassigned';
    return `<tr><td>${idx + 1}</td><td><strong>${esc(p.n)}</strong></td><td>${esc(p.c)}</td><td>${esc(p.role)}</td><td>₹${p.base} L</td><td>${p.r}</td><td>${p.runs}</td><td>${p.wk}</td><td>${esc(b)}</td></tr>`;
  }).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>IPL Auction — All Players PDF</title>
  <style>
    body{font-family:Arial,sans-serif;color:#111;padding:20px;font-size:12px}
    h1{margin:0 0 4px;color:#0b183e}
    table{width:100%;border-collapse:collapse;margin-top:10px}
    th,td{border:1px solid #ccc;padding:5px 7px;text-align:left}
    th{background:#f4f6fb}
    @media print{button{display:none}}
  </style></head><body>
  <h1>IPL Auction — All Players (${players.length})</h1>
  <p>Generated on ${new Date().toLocaleString()} <button onclick="window.print()" style="margin-left:12px;padding:6px 12px;cursor:pointer">Save / Print PDF</button></p>
  <table><tr><th>#</th><th>Name</th><th>Country</th><th>Role</th><th>Base</th><th>Rating</th><th>Runs</th><th>Wickets</th><th>Basket</th></tr>${rowsHtml}</table>
  <script>window.onload=()=>{setTimeout(()=>window.print(),250);}<\/script>
  </body></html>`;
  const win = window.open('', '_blank');
  if (!win) return showToast('Please allow pop-ups in your browser to download the PDF.', 'error');
  win.document.open();
  win.document.write(html);
  win.document.close();
  showToast('Opened All Players PDF print preview.', 'success');
}

function renderPlayersTab() {
  const filtered = players.filter(p =>
    (p.n + ' ' + p.c + ' ' + p.role).toLowerCase().includes(searchQ.toLowerCase())
  );

  return `
    <div class="card">
      <h2 style="font-size:28px;color:var(--gold)">Add New Player</h2>
      <div class="form-grid">
        <div class="field"><label>Name</label><input id="npName" placeholder="Player Name"></div>
        <div class="field"><label>Role</label><select id="npRole"><option>BAT</option><option>BOWL</option><option>AR</option><option>WK</option></select></div>
        <div class="field"><label>Country</label><input id="npCountry" value="India"></div>
        <div class="field"><label>Base Price (Lakh)</label><input id="npBase" type="number" value="100"></div>
        <div class="field"><label>Rating</label><input id="npRating" type="number" value="80"></div>
        <div class="field"><label>Runs</label><input id="npRuns" type="number" value="500"></div>
        <div class="field"><label>Wickets</label><input id="npWk" type="number" value="10"></div>
        <div class="field"><label>Picture</label><input id="npPhoto" type="file" accept="image/*"></div>
        <button class="go" onclick="addNewPlayer()">+ Add Player</button>
      </div>
    </div>

    <div class="card">
      <div class="topbar" style="margin-bottom:10px">
        <h2 style="font-size:28px;color:var(--gold)">All Players (${filtered.length})</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input placeholder="Search player, country, or role..." value="${esc(searchQ)}" oninput="searchQ=this.value;render()" style="min-width:240px">
          <button class="secondary" onclick="downloadAllPlayersPDF()">Download PDF</button>
        </div>
      </div>
      <table>
        <tr>
          <th>Pic</th><th>Name</th><th>Country</th><th>Role</th><th>Base (L)</th><th>Rating</th><th>Runs</th><th>Wickets</th><th>Upload Pic</th><th>Edit</th>
        </tr>
        ${filtered.slice(0, 120).map(p => {
          const thumb = p.photo
            ? `<img class="thumb" src="${esc(p.photo)}" alt="">`
            : `<div class="thumb">${esc(p.n.split(' ').map(w => w[0]).join('').slice(0, 2))}</div>`;
          if (editingId === p.id) {
            return `
              <tr>
                <td>${thumb}</td>
                <td><input id="edName" value="${esc(p.n)}" style="width:150px"></td>
                <td><input id="edCountry" value="${esc(p.c)}" style="width:100px"></td>
                <td><select id="edRole">${['BAT', 'BOWL', 'AR', 'WK'].map(r => `<option ${p.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
                <td><input id="edBase" type="number" value="${p.base}" style="width:75px"></td>
                <td><input id="edRating" type="number" value="${p.r}" style="width:65px"></td>
                <td><input id="edRuns" type="number" value="${p.runs}" style="width:75px"></td>
                <td><input id="edWk" type="number" value="${p.wk}" style="width:65px"></td>
                <td><input type="file" accept="image/*" onchange="handleRowImageUpload(${p.id}, this)" style="width:150px"></td>
                <td>
                  <button class="go" onclick="saveEditedPlayer(${p.id})">Save</button>
                  <button onclick="editingId=null;render()">Cancel</button>
                </td>
              </tr>
            `;
          }
          return `
            <tr>
              <td>${thumb}</td>
              <td><strong>${esc(p.n)}</strong></td>
              <td>${esc(p.c)}</td>
              <td>${esc(p.role)}</td>
              <td>₹${p.base} L</td>
              <td>${p.r}</td>
              <td>${p.runs}</td>
              <td>${p.wk}</td>
              <td><input type="file" accept="image/*" onchange="handleRowImageUpload(${p.id}, this)" style="width:160px"></td>
              <td><button class="secondary" onclick="editingId=${p.id};render()">Edit</button></td>
            </tr>
          `;
        }).join('')}
      </table>
    </div>
  `;
}

function renderBasketsTab() {
  const curList = baskets[activeBasket] || [];
  const matches = players
    .filter(p => (p.n + ' ' + p.c + ' ' + p.role).toLowerCase().includes(basketSearchQ.toLowerCase()))
    .sort((a, b) => (findPlayerBasket(a.id) ? 1 : 0) - (findPlayerBasket(b.id) ? 1 : 0));

  return `
    <div class="basket-grid">
      <div class="card">
        <h2 style="font-size:28px;color:var(--gold)">Basket Sequence</h2>
        <p style="font-size:13px;color:var(--mute)">Order in which baskets appear in Play with AI &amp; Play with Friends (e.g. B1 → B2 → B3).</p>
        ${sequence.map((bName, idx) => `
          <div class="seq-item ${bName === activeBasket ? 'active' : ''}">
            <div style="cursor:pointer;flex:1" onclick="activeBasket='${bName}';render()">
              <strong>${idx + 1}. ${esc(bName)}</strong>
              <small style="color:var(--mute);margin-left:6px">(${(baskets[bName] || []).length}/15)</small>
            </div>
            <div style="display:flex;gap:4px">
              <button onclick="moveBasket(${idx}, -1)" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button onclick="moveBasket(${idx}, 1)" ${idx === sequence.length - 1 ? 'disabled' : ''}>↓</button>
            </div>
          </div>
        `).join('')}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="secondary" onclick="addNewBasket()">+ Add Basket</button>
          <button class="go" onclick="saveBasketsToBackend('Basket sequence saved!')">Save Sequence</button>
        </div>
      </div>

      <div class="card">
        <div class="topbar" style="margin-bottom:10px">
          <div>
            <h2 style="font-size:28px;color:var(--gold)">${esc(activeBasket)} — ${curList.length}/15 Players</h2>
            <small style="color:var(--mute)">Rule: Add up to 15 players per basket. A player already in one basket cannot be added to another basket.</small>
          </div>
          <button class="go" onclick="saveBasketsToBackend('Saved ${esc(activeBasket)} (${curList.length} players)!')">Save ${esc(activeBasket)}</button>
        </div>

        <div style="margin-bottom:12px">
          ${curList.length ? curList.map(id => {
            const p = players.find(x => x.id === id);
            if (!p) return '';
            return `<span class="pill">${esc(p.n)} (${p.role}) <button class="danger" style="padding:1px 6px;font-size:11px" onclick="removePlayerFromBasket(${id})">×</button></span>`;
          }).join('') : '<small style="color:var(--mute)">No players in this basket yet. Pick players below.</small>'}
        </div>

        <input placeholder="Search player name to add to ${esc(activeBasket)}..." value="${esc(basketSearchQ)}" oninput="basketSearchQ=this.value;render()" style="width:100%;margin-bottom:10px">
        <table>
          <tr><th>Name</th><th>Role</th><th>Country</th><th>Base</th><th>Rating</th><th>Action</th></tr>
          ${matches.map(p => {
            const assignedTo = findPlayerBasket(p.id);
            const btnLabel = assignedTo
              ? `In ${esc(assignedTo)}`
              : `+ Add to ${esc(activeBasket)}`;
            const disabled = Boolean(assignedTo) || curList.length >= 15;
            return `
              <tr>
                <td>${esc(p.n)}</td>
                <td>${esc(p.role)}</td>
                <td>${esc(p.c)}</td>
                <td>₹${p.base} L</td>
                <td>${p.r}</td>
                <td><button class="secondary" onclick="addPlayerToBasket(${p.id})" ${disabled ? 'disabled' : ''}>${btnLabel}</button></td>
              </tr>
            `;
          }).join('')}
        </table>
      </div>
    </div>
  `;
}

async function handleLogoUpload(franchiseIdx, input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const url = await uploadImageFile(file);
    logos[String(franchiseIdx)] = url;
    await api('/api/admin/logos', { method: 'POST', body: JSON.stringify({ logos }) });
    showToast(`Uploaded logo for ${FRANCHISES[franchiseIdx]}!`, 'success');
  } catch (e) {
    showToast(e.message || 'Logo upload failed.', 'error');
  }
}

async function savePolicyToBackend() {
  const val = document.getElementById('policyEditor').value.trim();
  if (!val) return showToast('Policy text cannot be empty.', 'error');
  policyText = val;
  await api('/api/admin/policy', { method: 'POST', body: JSON.stringify({ policy: policyText }) });
  showToast('Registration Privacy Policy saved!', 'success');
}

function renderLogosTab() {
  return `
    <div class="card">
      <h2 style="font-size:28px;color:var(--gold)">10 IPL Franchise Logos</h2>
      <p style="color:var(--mute);font-size:13px">Upload logos for all 10 franchises. They appear in Team Selection, Friends Room, Auction Bidder Cards, and Leaderboard.</p>
      <table>
        <tr><th>#</th><th>Logo</th><th>Franchise Name</th><th>Upload Logo</th></tr>
        ${FRANCHISES.map((name, idx) => {
          const url = logos[String(idx)];
          const img = url
            ? `<img class="thumb" src="${esc(url)}" alt="${esc(name)}">`
            : `<div class="thumb">${esc(name.split(' ').map(w => w[0]).join('').slice(0, 3))}</div>`;
          return `
            <tr>
              <td>${idx + 1}</td>
              <td>${img}</td>
              <td><strong>${esc(name)}</strong></td>
              <td><input type="file" accept="image/*" onchange="handleLogoUpload(${idx}, this)"></td>
            </tr>
          `;
        }).join('')}
      </table>
    </div>
  `;
}

function renderUsersTab() {
  return `
    <div class="card">
      <div class="topbar" style="margin-bottom:10px">
        <div>
          <h2 style="font-size:28px;color:var(--gold)">Registered Users — Total: ${usersList.length}</h2>
          <small style="color:var(--mute)">All registered players in Turso DB with Name, Email ID, and Remove control.</small>
        </div>
        <button class="secondary" onclick="loadAdminData()">Refresh Users</button>
      </div>
      <table>
        <tr><th>#</th><th>User ID</th><th>Name</th><th>Email ID</th><th>Age</th><th>Action</th></tr>
        ${usersList.length ? usersList.map((u, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${esc(u.user_id)}</strong></td>
            <td>${esc(u.name)}</td>
            <td>${esc(u.email || '—')}</td>
            <td>${u.age ?? '—'}</td>
            <td><button class="danger" onclick="removeUser('${esc(u.user_id)}')">Remove</button></td>
          </tr>
        `).join('') : '<tr><td colspan="6"><small style="color:var(--mute)">No registered users found.</small></td></tr>'}
      </table>
    </div>
  `;
}

function renderPolicyTab() {
  return `
    <div class="card" style="max-width:760px">
      <h2 style="font-size:28px;color:var(--gold)">Registration Privacy Policy</h2>
      <p style="color:var(--mute);font-size:13px">This policy is shown to users when they click "View policy" on the Registration screen.</p>
      <textarea id="policyEditor" rows="7" style="width:100%;font:inherit;padding:10px;border-radius:8px;border:1px solid var(--line);background:rgba(8,19,50,0.95);color:var(--ink)">${esc(policyText)}</textarea>
      <div style="margin-top:12px">
        <button class="go" onclick="savePolicyToBackend()">Save Privacy Policy</button>
      </div>
    </div>
  `;
}

function render() {
  adminApp.innerHTML = `
    <div class="card topbar">
      <div>
        <h1 style="margin:0;font-size:36px;color:var(--gold)">IPL AUCTION — ADMIN PANEL</h1>
        <small style="color:var(--mute)">Manage players, 15-player baskets, 10 franchise logos &amp; registration policy (2nd Server)</small>
      </div>
      <div class="tabs">
        <button class="${activeTab === 'players' ? 'go' : 'secondary'}" onclick="activeTab='players';render()">Players &amp; Images</button>
        <button class="${activeTab === 'baskets' ? 'go' : 'secondary'}" onclick="activeTab='baskets';render()">15-Player Baskets</button>
        <button class="${activeTab === 'logos' ? 'go' : 'secondary'}" onclick="activeTab='logos';render()">10 Franchise Logos</button>
        <button class="${activeTab === 'users' ? 'go' : 'secondary'}" onclick="activeTab='users';render()">Users (${usersList.length})</button>
        <button class="${activeTab === 'policy' ? 'go' : 'secondary'}" onclick="activeTab='policy';render()">Privacy Policy</button>
        <button onclick="window.open(mainGameUrl, '_blank')">Open Auction Game</button>
      </div>
    </div>
    ${activeTab === 'players' ? renderPlayersTab() : activeTab === 'baskets' ? renderBasketsTab() : activeTab === 'logos' ? renderLogosTab() : activeTab === 'users' ? renderUsersTab() : renderPolicyTab()}
    ${toastMsg ? `<div class="toast ${toastType}">${esc(toastMsg)}</div>` : ''}
    ${pendingConfirm ? `
      <div class="modal-backdrop">
        <div class="modal-box">
          <h3 style="font-size:24px;color:var(--gold);margin-top:0">Confirm Action</h3>
          <p style="margin:8px 0 16px">${esc(pendingConfirm.message)}</p>
          <div style="display:flex;gap:10px;justify-content:flex-end">
            <button onclick="runPendingConfirm(false)">Cancel</button>
            <button class="danger" onclick="runPendingConfirm(true)">Confirm Remove</button>
          </div>
        </div>
      </div>
    ` : ''}
  `;
}

loadAdminData();
