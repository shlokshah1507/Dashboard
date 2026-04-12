import { auth, db, googleProvider, sendPasswordResetEmail } from "./firebase-init.js";
import { 
    signInWithEmailAndPassword, 
    createUserWithEmailAndPassword, 
    signInAnonymously, 
    signInWithPopup, 
    updateProfile, 
    onAuthStateChanged, 
    signOut,
    setPersistence,
    browserLocalPersistence,
    browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/10.10.0/firebase-auth.js";
import { 
    doc, 
    setDoc, 
    onSnapshot, 
    writeBatch, 
    collection, 
    getDocs 
} from "https://www.gstatic.com/firebasejs/10.10.0/firebase-firestore.js";

// --- APPLICATION STATE ---
let state = {
    tasks: [],
    skills: [],
    skillsDone: [],
    vault: [],
    vaultDone: [],
    budget: {}, 
    bLimit: {},
    bRoll: true,
    god: [],
    godDone: [],
    lastDate: "",
    appTitle: "DISCIPLINE DASHBOARD",
    confirmPrefs: {
        skills: true,
        vault: true,
        trackerReset: true,
        budgetReset: true,
        godDelete: true,
        linkDelete: true
    }
};

let currentUser = null;
let unsubscribe = null;
// --- SHUFFLE FLASH HELPER ---
// Animate the card/row element directly on click — immune to Firestore re-render timing
const flashElement = (el, dir) => {
    if (!el) return;
    const cls = dir < 0 ? 'shuffle-up' : 'shuffle-down';
    el.classList.remove('shuffle-up', 'shuffle-down');
    void el.offsetWidth; // Force reflow so animation restarts cleanly
    el.classList.add(cls);
    el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
};

// --- UI ELEMENTS ---
const authView = document.getElementById('auth-view');
const todoView = document.getElementById('todo-view');
// dashboard-view has been merged into todo-view as a section
const welcomeGreeting = document.getElementById('welcomeGreeting');
const profileTrigger = document.getElementById('profileTrigger');
const profileDropdown = document.getElementById('profileDropdown');
const dropName = document.getElementById('dropName');
const dropEmail = document.getElementById('dropEmail');

// --- VIEW NAVIGATION ---
const showView = (viewId) => {
    [authView, todoView].forEach(v => {
        if (v) v.style.display = 'none';
    });
    const target = document.getElementById(viewId);
    if (target) {
        if (viewId === 'auth-view') target.style.display = 'flex';
        else target.style.display = 'block';
    }
};

// --- AUTH UI UTILS ---
const displayError = (msg) => {
    const errorEl = document.getElementById('authError');
    if (errorEl) {
        errorEl.innerText = msg;
        errorEl.style.color = 'var(--del)';
    }
};

const displayStatus = (msg) => {
    const errorEl = document.getElementById('authError');
    if (errorEl) {
        errorEl.innerText = msg;
        errorEl.style.color = 'var(--acc)';
    }
};

const clearStatus = () => {
    const errorEl = document.getElementById('authError');
    if (errorEl) {
        errorEl.innerText = "";
        errorEl.style.color = 'var(--del)';
    }
};

// Maps raw Firebase error codes to friendly, readable messages
const getFriendlyError = (code) => {
    const map = {
        'auth/wrong-password':          'Wrong email or password.',
        'auth/user-not-found':          'Wrong email or password.',
        'auth/invalid-credential':      'Wrong email or password.',
        'auth/invalid-email':           'Please enter a valid email address.',
        'auth/email-already-in-use':    'An account with this email already exists.',
        'auth/weak-password':           'Password must be at least 6 characters.',
        'auth/too-many-requests':       'Too many attempts. Please try again later.',
        'auth/network-request-failed':  'Network error. Check your connection.',
        'auth/user-disabled':           'This account has been disabled.',
    };
    return map[code] || 'Something went wrong. Please try again.';
};

const showAuthForm = (type) => {
    const lForm = document.getElementById('loginForm');
    const sForm = document.getElementById('signupForm');
    const lTog = document.getElementById('toggleLogin');
    const sTog = document.getElementById('toggleSignup');
    if(type === 'login') {
        lForm.style.display = 'block'; sForm.style.display = 'none';
        lTog.classList.add('active'); sTog.classList.remove('active');
    } else {
        lForm.style.display = 'none'; sForm.style.display = 'block';
        lTog.classList.remove('active'); sTog.classList.add('active');
    }
};

// --- AUTH CORE LOGIC ---
const updateProfileUI = (user) => {
    if (!user) return;
    const name = user.displayName || "User";
    const email = user.email || "No Email";
    
    // Dynamic Icon Logic: Extract initials properly
    let initials = "--";
    if (user.displayName) {
        const parts = user.displayName.trim().split(/\s+/);
        if (parts.length >= 2) {
            initials = (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
        } else {
            initials = user.displayName.substring(0, 2).toUpperCase();
        }
    } else if (user.email) {
        initials = user.email.substring(0, 2).toUpperCase();
    }
    
    profileTrigger.innerText = initials;
    welcomeGreeting.innerText = `Welcome, ${name}!`;
    dropName.innerText = name;
    dropEmail.innerText = email;
};

// Persistence is applied per sign-in based on "Keep me signed in" checkbox (session by default)
const applyPersistence = () => {
    const keepSignedIn = document.getElementById('keepSignedIn');
    const persist = (keepSignedIn && keepSignedIn.checked) ? browserLocalPersistence : browserSessionPersistence;
    return setPersistence(auth, persist).catch(err => console.error("Persistence error", err));
};



// --- CLOUD SYNC ---
const setupFirestoreSync = (uid) => {
    if (unsubscribe) unsubscribe();
    const userDocRef = doc(db, "users", uid);
    unsubscribe = onSnapshot(userDocRef, (docSnap) => {
        if (docSnap.exists()) {
            state = { ...state, ...docSnap.data() };
            
            // Check for daily reset before rendering
            trackerEngine.checkDailyReset();

            // Ensure UI shows potentially new app title immediately
            if (state.appTitle) {
                const titleEl = document.getElementById('appTitleText');
                if (titleEl) titleEl.innerText = state.appTitle;
            }
            renderAll();
        } else {
            saveState();
        }
    });
};

const saveState = async () => {
    if (!currentUser) return;
    try {
        await setDoc(doc(db, "users", currentUser.uid), state);
    } catch (e) {
        console.error("Sync Error:", e);
    }
};

const renderAll = () => {
    trackerEngine.render();
    engineSkills.render();
    engineVault.render();
    budgetEngine.render();
    godEngine.render();
};

// --- ENGINES ---
const navEngine = {
    switch: async (id, btn) => {
        // Feature 4: God Mode Warning
        if (godModeDirty) {
            const confirmed = await modalConfirm("Unsaved changes in God Mode will be lost. Proceed anyway?", "godNav");
            if (!confirmed) return;
            godModeDirty = false; // Reset flag on confirmed navigation
        }

        document.querySelectorAll('section').forEach(s => s.classList.remove('active'));
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        const target = document.getElementById(id);
        if(target) target.classList.add('active');
        if(btn) btn.classList.add('active');
        window.scrollTo(0,0);
    }
};

// --- MODAL ENGINE (Feature 5 & 6) ---
let modalResolve = null;
const modalConfirm = (message, prefType) => {
    // Check granular permission (Feature 6)
    if (state.confirmPrefs && state.confirmPrefs[prefType] === false) {
        return Promise.resolve(true);
    }

    currentPrefType = prefType; // Store for action handler
    const modal = document.getElementById('customConfirmModal');
    const msgEl = document.getElementById('modalMessage');
    const dontAsk = document.getElementById('modalDontAskAgain');
    
    msgEl.innerText = message;
    dontAsk.checked = false;
    modal.style.display = 'flex';

    return new Promise((resolve) => {
        modalResolve = resolve;
    });
};

const handleModalAction = (success) => {
    const modal = document.getElementById('customConfirmModal');
    const dontAsk = document.getElementById('modalDontAskAgain');
    
    // Save preference if "Don't ask again" is checked
    if (success && dontAsk.checked) {
        // Figure out which preference type we were just dealing with.
        // We'll pass the prefType to the handler or store it globally.
        if (currentPrefType) {
            state.confirmPrefs[currentPrefType] = false;
            saveState();
        }
    }

    modal.style.display = 'none';
    if (modalResolve) modalResolve(success);
};

let currentPrefType = null;
const modalConfirmWrapper = (message, prefType) => {
    currentPrefType = prefType;
    return modalConfirm(message, prefType);
};

// --- NAVIGATION DIRTY FLAG ---
let godModeDirty = false;


const abstractLib = (type) => {
    const list = type === 'sk' ? 'skills' : 'vault';
    const done = type === 'sk' ? 'skillsDone' : 'vaultDone';
    const nameId = type === 'sk' ? 'skName' : 'vtName';
    const noteId = type === 'sk' ? 'skNotes' : 'vtNotes';
    const activeCont = type === 'sk' ? 'skActive' : 'vtActive';
    const doneCont = type === 'sk' ? 'skDone' : 'vtDone';
    
    return {
        create: () => {
            const n = document.getElementById(nameId).value;
            const nt = document.getElementById(noteId).value;
            if(!n) return;
            state[list].push({id: Date.now(), n, nt, links: []});
            document.getElementById(nameId).value = ""; document.getElementById(noteId).value = "";
            saveState();
        },
        editName: (id) => {
            const view = document.getElementById(`ti-view-${id}`);
            const edit = document.getElementById(`ti-edit-${id}`);
            const btn = document.getElementById(`ti-btn-${id}`);
            if (edit.style.display === "none" || !edit.style.display) {
                view.style.display = "none";
                edit.style.display = "inline-block";
                edit.focus();
                btn.innerText = "💾";
            } else {
                const item = state[list].find(x => x.id === id);
                if (item && edit.value.trim()) {
                    item.n = edit.value.trim();
                    saveState();
                }
                view.style.display = "inline";
                edit.style.display = "none";
                btn.innerText = "✎";
            }
        },
        editNote: (id) => {
            const btn = document.getElementById(`nt-btn-${id}`);
            const view = document.getElementById(`nt-view-${id}`);
            const edit = document.getElementById(`nt-edit-${id}`);
            if (btn.innerText === "Edit Note") {
                view.style.display = "none";
                edit.style.display = "block";
                edit.focus();
                btn.innerText = "Save Note";
                btn.style.background = "var(--done)";
                btn.style.color = "#121212";
            } else {
                const item = state[list].find(x => x.id === id);
                if (item) {
                    item.nt = edit.value;
                    saveState();
                }
            }
        },
        downloadItem: (id) => {
            const item = state[done].find(x => x.id === id) || state[list].find(x => x.id === id);
            if (!item) return;
            const linksInfo = item.links.map((l, i) => `${i+1}. ${l.url} [${l.d ? 'Completed' : 'Pending'}]`).join('\n');
            const content = `TITLE: ${item.n}\n` + "=".repeat(20) + `\n\nNOTES:\n${item.nt}\n\nLINKS:\n${linksInfo || 'No links available.'}`;
            const blob = new Blob([content], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${item.n.replace(/\s+/g, '_')}_notes.txt`;
            a.click();
            URL.revokeObjectURL(url);
        },
        moveItem: (idx, dir) => {
            const newIdx = idx + dir;
            if (newIdx < 0 || newIdx >= state[list].length) return;
            const temp = state[list][idx];
            state[list][idx] = state[list][newIdx];
            state[list][newIdx] = temp;
            saveState();
        },
        moveLink: (itemId, linkIdx, dir) => {
            const item = state[list].find(x => x.id === itemId);
            const newIdx = linkIdx + dir;
            if (!item || newIdx < 0 || newIdx >= item.links.length) return;
            const temp = item.links[linkIdx];
            item.links[linkIdx] = item.links[newIdx];
            item.links[newIdx] = temp;
            saveState();
        },
        addLink: (id, url) => {
            const it = state[list].find(x => x.id === id);
            if(it) { it.links.push({url, d: false}); saveState(); }
        },
        toggleLink: (itemId, linkIdx, isDoneList) => {
            const targetList = isDoneList ? state[done] : state[list];
            const item = targetList.find(x => x.id === itemId);
            if(item && item.links[linkIdx]) { item.links[linkIdx].d = !item.links[linkIdx].d; saveState(); }
        },
        delLink: async (id, li, isDoneList) => {
            const confirmed = await modalConfirmWrapper("Are you sure you want to delete this link?", "linkDelete");
            if(confirmed) {
                const targetList = isDoneList ? state[done] : state[list];
                const it = targetList.find(x => x.id === id);
                if (it) {
                    it.links.splice(li, 1); 
                    saveState(); 
                }
            }
        },
        cancelItem: async (id) => { 
            const confirmed = await modalConfirmWrapper("Are you sure you want to delete this item?", type === 'sk' ? 'skills' : 'vault');
            if(confirmed) {
                state[list] = state[list].filter(x => x.id !== id); 
                saveState(); 
            }
        },
        finish: (id) => { const i = state[list].findIndex(x => x.id === id); state[done].push(state[list].splice(i, 1)[0]); saveState(); },
        undo: (id) => { const i = state[done].findIndex(x => x.id === id); state[list].push(state[done].splice(i, 1)[0]); saveState(); },
        render: () => {
            const a = document.getElementById(activeCont), d = document.getElementById(doneCont);
            if (!a || !d) return;

            let activeHtml = "";
            state[list].forEach((item, index) => {
                let lH = item.links.map((l, i) => {
                    return `
                    <div class="link-row ${l.d ? 'link-done' : ''}">
                        <span style="color:var(--acc); font-weight:bold; margin-right:5px;">${i+1}.</span>
                        <span class="preview-link-btn" data-url="${l.url}" style="color:var(--acc); cursor:pointer; text-decoration:underline; font-size:0.85em; flex:1; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;">${l.url}</span>
                        <div style="display:flex; gap:3px;">
                            <button class="btn-sm move-link-btn" data-id="${item.id}" data-idx="${i}" data-dir="-1" style="background:#475569; color:white;">↑</button>
                            <button class="btn-sm move-link-btn" data-id="${item.id}" data-idx="${i}" data-dir="1" style="background:#475569; color:white;">↓</button>
                            <button class="btn-sm btn-done toggle-link-btn" data-id="${item.id}" data-idx="${i}">${l.d ? 'Undo' : 'Done'}</button>
                            <button class="btn-sm btn-delete del-link-btn" data-id="${item.id}" data-idx="${i}">✕</button>
                        </div>
                    </div>`;
                }).join("");

                activeHtml += `
                    <div class="card">
                        <div class="item-row">
                            <span>
                                <b style="color:var(--acc)">#${index + 1}</b> 
                                <span id="ti-view-${item.id}">${item.n}</span>
                                <input id="ti-edit-${item.id}" class="title-in-mini" style="display:none; width:auto; padding:2px 5px; margin:0; background:rgba(0,0,0,0.5); color:var(--acc); border:1px solid var(--acc); border-radius:4px;" value="${item.n}">
                                <button id="ti-btn-${item.id}" class="btn-sm edit-title-btn" data-id="${item.id}" style="background:transparent; color:var(--acc); min-width:24px; padding:0; margin-left:5px;">✎</button>
                            </span>
                            <div style="display:flex; gap:5px;">
                                <button class="btn-sm move-item-btn" data-idx="${index}" data-dir="-1" style="background:var(--acc); color:#000">↑</button>
                                <button class="btn-sm move-item-btn" data-idx="${index}" data-dir="1" style="background:var(--acc); color:#000">↓</button>
                            </div>
                        </div>
                        <div style="margin: 10px 0;">
                            <textarea id="nt-edit-${item.id}" style="display:none; width:100%; background:#020617; color:#fff; border:1px solid #334155; border-radius:6px; padding:8px; font-family:inherit; resize:vertical;">${item.nt}</textarea>
                            <p id="nt-view-${item.id}" style="font-size:0.9em; opacity:0.8; white-space:pre-wrap;">${item.nt}</p>
                            <button id="nt-btn-${item.id}" class="btn-sm edit-note-btn" data-id="${item.id}" style="background:#475569; color:white; margin-top:5px;">Edit Note</button>
                        </div>
                        <input class="link-in add-link-input" data-id="${item.id}" placeholder="Add URL + Enter">
                        ${lH}
                        <div class="btn-group">
                            <button class="btn btn-done finish-item-btn" data-id="${item.id}">Complete</button>
                            <button class="btn btn-delete cancel-item-btn" data-id="${item.id}">Delete</button>
                        </div>
                    </div>`;
            });
            a.innerHTML = activeHtml;

            // Render completed items
            let doneHtml = "";
            state[done].forEach((item, index) => {
                let lH = item.links.map((l, i) => `<div class="link-row ${l.d ? 'link-done' : ''}"><span style="color:var(--done); font-weight:bold; margin-right:5px;">${i+1}.</span><span class="preview-link-btn" data-url="${l.url}" style="color:var(--acc); cursor:pointer; text-decoration:underline;">${l.url}</span></div>`).join("");
                doneHtml += `
                    <div class="card completed-card">
                        <div class="item-row">
                            <b>#${index + 1} ${item.n} (Done)</b>
                            <button class="btn-sm download-item-btn" data-id="${item.id}" style="background:#0ea5e9; color:white; width:auto; padding:0 10px;">Download Notes</button>
                        </div>
                        <p style="white-space:pre-wrap;">${item.nt}</p>
                        ${lH}
                        <div class="btn-group">
                            <button class="btn btn-reset undo-item-btn" data-id="${item.id}">Undo Mastery</button>
                        </div>
                    </div>`;
            });
            d.innerHTML = doneHtml;
        }

    };
};

const engineSkills = abstractLib('sk');
const engineVault = abstractLib('vt');

const trackerEngine = {
    addTask: () => { const v = document.getElementById('tIn').value; if(!v) return; state.tasks.push({id:Date.now(), n:v, d:false}); document.getElementById('tIn').value=""; saveState(); },
    toggle: (id) => { const t = state.tasks.find(x => x.id === id); if(t) { t.d = !t.d; saveState(); } },
    cancel: (id) => { state.tasks = state.tasks.filter(x => x.id !== id); saveState(); },
    manualReset: async () => {
        const confirmed = await modalConfirmWrapper("WARNING: This will move all completed tasks back to pending for a new day. Proceed?", "trackerReset");
        if(confirmed) {
            state.tasks.forEach(t => t.d = false);
            saveState();
        }
    },
    checkDailyReset: () => {
        const today = new Date().toDateString();
        if (state.lastDate && state.lastDate !== today) {
            // New Day Protocol
            console.log("New day detected. Resetting tasks...");
            state.tasks.forEach(t => t.d = false);
            state.lastDate = today;
            saveState(); // Sync back immediately
            return true;
        }
        if (!state.lastDate) {
            state.lastDate = today;
            saveState();
        }
        return false;
    },
    render: () => {
        const a=document.getElementById('tActive'), d=document.getElementById('tDone'); if(!a || !d) return; a.innerHTML=""; d.innerHTML="";
        state.tasks.forEach(t => { 
            const h = `
                <div class="card" style="display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; gap: 15px;">
                    <span>${t.n}</span>
                    <div style="display:flex; white-space:nowrap;">
                        <button class="btn ${t.d?'btn-reset':'btn-done'} toggle-task-btn" data-id="${t.id}">${t.d?'Undo':'Done'}</button>
                        <button class="btn btn-delete cancel-task-btn" data-id="${t.id}">✕</button>
                    </div>
                </div>`; 
            t.d ? d.innerHTML += h : a.innerHTML += h; 
        });
    }
};

const budgetEngine = {
    getK: (date = new Date()) => date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0"),
    updateSettings: () => {
        const limitIn = document.getElementById('bConfigLimit').value;
        const rollIn = document.getElementById('bConfigRoll').checked;
        if (limitIn) {
            const ck = budgetEngine.getK();
            state.bLimit[ck] = Number(limitIn);
        }
        state.bRoll = rollIn;
        saveState();
    },
    log: () => { 
        const a = document.getElementById('bAmt').value; if(!a || a <= 0) return; 
        const now = new Date(); const k = budgetEngine.getK(now); 
        const dtStr = now.toLocaleDateString() + " " + now.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
        if(!state.budget[k]) state.budget[k] = []; 
        state.budget[k].push({id: Date.now(), v: Number(a), dt: dtStr}); 
        document.getElementById('bAmt').value = ""; saveState(); 
    },
    cancel: async (id, key) => { 
        const confirmed = await modalConfirmWrapper("Delete this entry?", "budgetDelete");
        if(!confirmed) return; 
        state.budget[key] = state.budget[key].filter(x => x.id !== id); 
        saveState(); 
    },
    hardReset: async () => { 
        const ck = budgetEngine.getK(); 
        const confirmed = await modalConfirmWrapper(`Wipe current month entries?`, "budgetReset");
        if(confirmed) { state.budget[ck] = []; saveState(); } 
    },
    downloadHistory: (key, format) => {
        const logs = state.budget[key] || [];
        if (logs.length === 0) { alert("No data to download for this month."); return; }
        
        let content = "";
        let fileName = `budget_history_${key}`;
        
        if (format === 'csv') {
            content = "Date,Amount\n" + logs.map(e => `"${e.dt}",${e.v}`).join("\n");
            fileName += ".csv";
        } else {
            content = `BUDGET HISTORY: ${key}\n` + "=".repeat(30) + "\n" + 
                      logs.map(e => `${e.dt}: ₹${e.v}`).join("\n") + 
                      `\n\nTotal Spent: ₹${logs.reduce((s, e) => s + e.v, 0)}`;
            fileName += ".txt";
        }
        
        const blob = new Blob([content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
    },
    render: () => {
        const ck = budgetEngine.getK(); 
        if (!state.bLimit[ck]) {
            const keys = Object.keys(state.bLimit).sort().reverse();
            state.bLimit[ck] = (state.bRoll && keys.length > 0) ? state.bLimit[keys[0]] : 3000;
        }
        const limit = state.bLimit[ck]; const logs = state.budget[ck] || []; const spent = logs.reduce((s, e) => s + e.v, 0); const rem = limit - spent; const per = limit > 0 ? Math.max(0, Math.min(100, (rem / limit) * 100)) : 0;
        const limE = document.getElementById('bConfigLimit'), rollE = document.getElementById('bConfigRoll'); if(limE) limE.value = limit; if(rollE) rollE.checked = state.bRoll;
        const rE = document.getElementById('bRem'), pE = document.getElementById('bPercent'), bE = document.getElementById('bBar'); if(rE) { rE.innerText = `Remaining: ₹${rem}`; rE.style.color = rem < 0 ? "#ef4444" : "white"; } if(pE) pE.innerText = `${Math.round(per)}%`; if(bE) { bE.style.width = `${per}%`; per < 20 ? bE.classList.add('low-budget') : bE.classList.remove('low-budget'); }
        const logsCont = document.getElementById('bLogs'); if(logsCont) logsCont.innerHTML = logs.length === 0 ? `<p style="opacity:0.5;">No expenses logged.</p>` : logs.map(e => `<div class="item-row" style="margin-bottom:8px; border-bottom:1px solid #334155; padding-bottom:5px;"><div><b>₹${e.v}</b> <small>${e.dt}</small></div><button class="btn-sm btn-delete cancel-budget-btn" data-id="${e.id}" data-key="${ck}">✕</button></div>`).reverse().join("");
        const hKeys = Object.keys(state.budget).filter(k => k !== ck && state.budget[k].length > 0).sort().reverse();
        const select = document.getElementById('hSelect'); if(select) select.innerHTML = `<option value="">-- Select Month --</option>` + hKeys.map(k => `<option value="${k}">${k}</option>`).join("");
    },
    viewHistory: (key) => {
        const display = document.getElementById('hDisplay');
        const toolbar = document.getElementById('budgetDownloadToolbar');
        if(!key) { 
            display.innerHTML = ""; 
            if(toolbar) toolbar.style.display = 'none';
            return; 
        }
        if(toolbar) {
            toolbar.style.display = 'flex';
            toolbar.dataset.key = key; // Store key for download button
        }
        const logs = state.budget[key] || []; const total = logs.reduce((s, e) => s + e.v, 0); const limit = state.bLimit[key] || 3000; const remaining = limit - total;
        display.innerHTML = `<div class="card" style="border: 1px solid var(--acc);"><h3 style="color: var(--acc); margin:0 0 10px 0;">Summary: ${key}</h3><p>Monthly Limit: ₹${limit}</p><p>Total Spent: <b>₹${total}</b></p><p>Remaining: <b style="color: ${remaining < 0 ? '#ef4444' : 'white'}">₹${remaining}</b></p><button id="historyDetailsBtn" class="btn" style="background:#0ea5e9; color:white; width:100%; margin-top:10px;">Details</button></div>`;
        document.getElementById('historyDetailsBtn').addEventListener('click', () => budgetEngine.viewFullHistory(key));
    },
    viewFullHistory: (key) => {
        const display = document.getElementById('hDisplay'); const logs = state.budget[key] || [];
        display.innerHTML = `<div class="card"><h3 style="color: var(--acc); margin:0 0 10px 0;">History: ${key}</h3><div style="max-height: 200px; overflow-y: auto; margin-bottom: 10px;">${logs.map(e => `<div class="item-row" style="border-bottom:1px solid #334155; padding:5px 0;"><span>${e.dt}</span> <b>₹${e.v}</b></div>`).reverse().join("")}</div><button id="historyBackBtn" class="btn" style="background:#a855f7; color:white; width:100%;">Back</button></div>`;
        document.getElementById('historyBackBtn').addEventListener('click', () => budgetEngine.viewHistory(key));
    }
};

const godEngine = {
    authorize: () => { const v = document.getElementById('gIn').value; if(!v) return; state.god.push({id: Date.now(), t: v}); document.getElementById('gIn').value = ""; saveState(); },
    finish: (id) => { const i = state.god.findIndex(x => x.id === id); state.godDone.push(state.god.splice(i, 1)[0]); saveState(); },
    undo: (id) => { const i = state.godDone.findIndex(x => x.id === id); state.god.push(state.godDone.splice(i, 1)[0]); saveState(); },
    edit: (id) => { const i = state.god.findIndex(x => x.id === id); const p = state.god.splice(i, 1)[0]; document.getElementById('gIn').value = p.t; saveState(); },
    delete: async (id, isDone) => { 
        const confirmed = await modalConfirmWrapper("Delete this principle?", "godDelete");
        if(!confirmed) return;
        const list = isDone ? 'godDone' : 'god'; 
        state[list] = state[list].filter(x => x.id !== id); 
        saveState(); 
    },
    downloadItem: (id) => {
        const item = state.godDone.find(x => x.id === id) || state.god.find(x => x.id === id);
        if (!item) return;
        const content = `GOD MODE PRINCIPLE:\n` + "=".repeat(20) + `\n\n${item.t}`;
        const blob = new Blob([content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const shortName = item.t.substring(0, 20).replace(/\s+/g, '_');
        a.download = `principle_${shortName}.txt`;
        a.click();
        URL.revokeObjectURL(url);
    },
    render: () => {
        const a = document.getElementById('gActive'), d = document.getElementById('gDone');
        if(a) a.innerHTML = state.god.map(p => `<div class="card"><pre style="white-space:pre-wrap; font-family:inherit;">${p.t}</pre><div class="btn-group"><button class="btn btn-done finish-god-btn" data-id="${p.id}">Achieved</button><button class="btn btn-reset edit-god-btn" data-id="${p.id}">Edit</button><button class="btn btn-delete del-god-btn" data-id="${p.id}" data-done="false">✕</button></div></div>`).reverse().join("");
        if(d) d.innerHTML = state.godDone.map(p => `
            <div class="card completed-card">
                <div class="item-row">
                    <pre style="white-space:pre-wrap; font-family:inherit; flex:1;">${p.t}</pre>
                    <button class="btn-sm download-god-btn" data-id="${p.id}" style="background:#0ea5e9; color:white; width:auto; padding:0 10px; margin-left:10px;">Download</button>
                </div>
                <div class="btn-group" style="margin-top:10px;">
                    <button class="btn btn-reset undo-god-btn" data-id="${p.id}">Undo</button>
                    <button class="btn btn-delete del-god-btn" data-id="${p.id}" data-done="true">Delete</button>
                </div>
            </div>`).reverse().join("");
    }
};

// --- DATA DASHBOARD LOGIC ---
// --- DETAILED DATA CORE ---
const exportGranular = (section) => {
    let dataToExport = {};
    if (section === 'FULL') {
        dataToExport = state;
    } else if (section === 'tasks') {
        dataToExport = { tasks: state.tasks };
    } else if (section === 'skills') {
        dataToExport = { skills: state.skills, skillsDone: state.skillsDone };
    } else if (section === 'vault') {
        dataToExport = { vault: state.vault, vaultDone: state.vaultDone };
    } else if (section === 'budget') {
        dataToExport = { budget: state.budget, bLimit: state.bLimit, bRoll: state.bRoll };
    } else if (section === 'god') {
        dataToExport = { god: state.god, godDone: state.godDone };
    }

    const dataStr = JSON.stringify(dataToExport, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const fileName = `discipline_${section}_${new Date().toISOString().slice(0, 10)}.json`;
    const link = document.createElement('a');
    link.setAttribute('href', dataUri);
    link.setAttribute('download', fileName);
    link.click();
};

const importGranular = (file, section) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const imported = JSON.parse(e.target.result);
            if (!confirm(`Importing ${section} data. This will merge with existing cloud data. Proceed?`)) return;

            if (section === 'FULL') {
                state = { ...state, ...imported };
            } else if (section === 'tasks') {
                state.tasks = [...state.tasks, ...(imported.tasks || [])];
            } else if (section === 'skills') {
                state.skills = [...state.skills, ...(imported.skills || [])];
                state.skillsDone = [...state.skillsDone, ...(imported.skillsDone || [])];
            } else if (section === 'vault') {
                state.vault = [...state.vault, ...(imported.vault || [])];
                state.vaultDone = [...state.vaultDone, ...(imported.vaultDone || [])];
            } else if (section === 'budget') {
                state.budget = { ...state.budget, ...(imported.budget || {}) };
                state.bLimit = { ...state.bLimit, ...(imported.bLimit || {}) };
                state.bRoll = imported.bRoll !== undefined ? imported.bRoll : state.bRoll;
            } else if (section === 'god') {
                state.god = [...state.god, ...(imported.god || [])];
                state.godDone = [...state.godDone, ...(imported.godDone || [])];
            }

            await saveState();
            renderAll();
            alert(`${section} data imported successfully!`);
            // Clear the specific file input after import
            const inputs = document.querySelectorAll('input[type="file"]');
            inputs.forEach(input => {
                if (input.files && input.files.length > 0) input.value = "";
            });
        } catch (err) { 
            console.error(err);
            alert("Invalid JSON file or structure."); 
        }
    };
    reader.readAsText(file);
};

// --- EVENT DELEGATION ---
document.body.addEventListener('click', (e) => {
    const target = e.target;
    
    // Tracker
    if (target.classList.contains('toggle-task-btn')) trackerEngine.toggle(Number(target.dataset.id));
    if (target.classList.contains('cancel-task-btn')) trackerEngine.cancel(Number(target.dataset.id));
    
    // Skills/Vault (abstractLib)
    // We need to know if it's engineSkills or engineVault. We can check existence in IDs.
    const getEngine = (id) => {
        if (state.skills.some(x => x.id === id) || state.skillsDone.some(x => x.id === id)) return engineSkills;
        return engineVault;
    };
    
    if (target.classList.contains('move-link-btn')) {
        const dir = Number(target.dataset.dir);
        // Flash the link row immediately on click — before any re-render
        flashElement(target.closest('.link-row'), dir);
        const id = Number(target.dataset.id);
        getEngine(id).moveLink(id, Number(target.dataset.idx), dir);
    }
    if (target.classList.contains('toggle-link-btn')) {
        const id = Number(target.dataset.id);
        getEngine(id).toggleLink(id, Number(target.dataset.idx), false);
    }
    if (target.classList.contains('del-link-btn')) {
        const id = Number(target.dataset.id);
        getEngine(id).delLink(id, Number(target.dataset.idx), false);
    }
    if (target.classList.contains('move-item-btn')) {
        const dir = Number(target.dataset.dir);
        const idx = Number(target.dataset.idx);
        // Flash the card immediately on click — before any re-render
        flashElement(target.closest('.card'), dir);
        const section = target.closest('section');
        if (section.id === 'skills') engineSkills.moveItem(idx, dir);
        else engineVault.moveItem(idx, dir);
    }
    if (target.classList.contains('edit-note-btn')) {
        const id = Number(target.dataset.id);
        getEngine(id).editNote(id);
    }
    if (target.classList.contains('edit-title-btn')) {
        const id = Number(target.dataset.id);
        getEngine(id).editName(id);
    }
    if (target.classList.contains('download-item-btn')) {
        const id = Number(target.dataset.id);
        getEngine(id).downloadItem(id);
    }
    if (target.classList.contains('finish-item-btn')) {
        const id = Number(target.dataset.id);
        getEngine(id).finish(id);
    }
    if (target.classList.contains('cancel-item-btn')) {
        const id = Number(target.dataset.id);
        getEngine(id).cancelItem(id);
    }
    if (target.classList.contains('undo-item-btn')) {
        const id = Number(target.dataset.id);
        // Check SkillsDone or VaultDone
        if (state.skillsDone.some(x => x.id === id)) engineSkills.undo(id);
        else engineVault.undo(id);
    }

    // Link Preview Popup logic
    if (target.classList.contains('preview-link-btn')) {
        const url = target.dataset.url;
        const popup = document.getElementById('linkPreviewPopup');
        const textEl = document.getElementById('previewUrlText');
        const openBtn = document.getElementById('openLinkBtn');
        
        textEl.innerText = url;
        openBtn.href = url;
        popup.style.display = 'flex';
    }
    
    if (target.id === 'closePreviewBtn' || target.id === 'linkPreviewPopup') {
        document.getElementById('linkPreviewPopup').style.display = 'none';
    }
    
    // Budget
    if (target.classList.contains('cancel-budget-btn')) budgetEngine.cancel(Number(target.dataset.id), target.dataset.key);
    
    // God Mode
    if (target.classList.contains('finish-god-btn')) godEngine.finish(Number(target.dataset.id));
    if (target.classList.contains('edit-god-btn')) godEngine.edit(Number(target.dataset.id));
    if (target.classList.contains('del-god-btn')) godEngine.delete(Number(target.dataset.id), target.dataset.done === 'true');
    if (target.classList.contains('undo-god-btn')) godEngine.undo(Number(target.dataset.id));
    if (target.classList.contains('download-god-btn')) godEngine.downloadItem(Number(target.dataset.id));
});

document.body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList.contains('add-link-input')) {
        const id = Number(e.target.dataset.id);
        const url = e.target.value;
        if (url) {
            if (state.skills.some(x => x.id === id)) engineSkills.addLink(id, url);
            else engineVault.addLink(id, url);
            e.target.value = "";
        }
    }
});

// --- INITIALIZATION & GLOBAL CLICK LISTENERS ---
window.addEventListener('DOMContentLoaded', () => {
    // Auth Toggles
    document.getElementById('toggleLogin').addEventListener('click', () => showAuthForm('login'));
    document.getElementById('toggleSignup').addEventListener('click', () => showAuthForm('signup'));

    // ── Forgot Password ───────────────────────────────────────────
    document.getElementById('forgotPasswordBtn').addEventListener('click', async () => {
        const email = document.getElementById('lEmail').value.trim();
        if (!email) {
            alert('Please enter your email address first.');
            return;
        }
        displayStatus('Sending reset email...');
        try {
            await sendPasswordResetEmail(auth, email);
            alert('Password reset email sent! Please check your inbox and spam folder.');
            clearStatus();
        } catch (error) {
            alert(getFriendlyError(error.code));
            clearStatus();
        }
    });

    // Auth Actions
    document.getElementById('signupBtn').addEventListener('click', async () => {
        const user = document.getElementById('sUser').value;
        const email = document.getElementById('sEmail').value;
        const pass = document.getElementById('sPass').value;
        if(!user || !email || !pass) return displayError("All protocols must be defined.");
        displayStatus("Creating account, please wait...");
        try {
            await applyPersistence();
            const userCredential = await createUserWithEmailAndPassword(auth, email, pass);
            await updateProfile(userCredential.user, { displayName: user });
            updateProfileUI(auth.currentUser);
            clearStatus();
        } catch (error) { displayError(getFriendlyError(error.code)); }
    });

    document.getElementById('loginBtn').addEventListener('click', async () => {
        const email = document.getElementById('lEmail').value;
        const pass = document.getElementById('lPass').value;
        if(!email || !pass) return displayError("Credentials required.");
        displayStatus("Login, please wait...");
        try { 
            await applyPersistence();
            await signInWithEmailAndPassword(auth, email, pass); 
            clearStatus();
        } 
        catch (error) { displayError(getFriendlyError(error.code)); }
    });

    document.getElementById('guestBtn').addEventListener('click', async () => {
        displayStatus("Guest login, please wait...");
        try {
            await applyPersistence();
            const userCredential = await signInAnonymously(auth);
            await updateProfile(userCredential.user, { displayName: "Guest User" });
            updateProfileUI(auth.currentUser);
            clearStatus();
        } catch (error) { displayError(getFriendlyError(error.code)); }
    });

    document.getElementById('googleBtn').addEventListener('click', async () => {
        // No loading text — just disable button to prevent double-click (avoids lag on cancel)
        const googleBtn = document.getElementById('googleBtn');
        googleBtn.disabled = true;
        googleBtn.style.opacity = '0.6';
        clearStatus();
        try { 
            await applyPersistence();
            await signInWithPopup(auth, googleProvider); 
        } 
        catch (error) {
            // Silently ignore popup closed by user; show error only for real failures
            if (error.code !== 'auth/popup-closed-by-user' && error.code !== 'auth/cancelled-popup-request') {
                displayError(getFriendlyError(error.code));
            }
        } finally {
            // Always re-enable button immediately — no lag
            googleBtn.disabled = false;
            googleBtn.style.opacity = '1';
        }
    });

    // Dashboard Global
    profileTrigger.addEventListener('click', (e) => { e.stopPropagation(); profileDropdown.classList.toggle('active'); });
    window.addEventListener('click', () => profileDropdown.classList.remove('active'));
    
    document.getElementById('signOutBtn').addEventListener('click', () => {
        if (confirm('Are you sure you want to sign out?')) signOut(auth);
    });
    document.getElementById('refreshSyncBtn').addEventListener('click', () => {
        if (confirm('Refresh sync will reload the page. Continue?')) window.location.reload();
    });
    document.getElementById('switchAccountBtn').addEventListener('click', () => {
        if (confirm('This will sign you out so you can switch accounts. Continue?')) signOut(auth);
    });
    document.getElementById('dashboardBtn').addEventListener('click', () => { 
        showView('todo-view');
        navEngine.switch('home', document.getElementById('nav-home')); 
    });

    // Nav
    document.getElementById('nav-home').addEventListener('click', function() { 
        navEngine.switch('home', this); 
    });
    document.getElementById('nav-tracker').addEventListener('click', function() { 
        navEngine.switch('tracker', this); 
    });
    document.getElementById('nav-skills').addEventListener('click', function() { 
        navEngine.switch('skills', this); 
    });
    document.getElementById('nav-channels').addEventListener('click', function() { 
        navEngine.switch('channels', this); 
    });
    document.getElementById('nav-budget').addEventListener('click', function() { 
        navEngine.switch('budget', this); 
    });
    document.getElementById('nav-god').addEventListener('click', function() { 
        navEngine.switch('god', this); 
    });

    // Dashboard Actions
    document.getElementById('addTaskBtn').addEventListener('click', () => trackerEngine.addTask());
    document.getElementById('resetTasksBtn').addEventListener('click', () => trackerEngine.manualReset());
    document.getElementById('addSkillBtn').addEventListener('click', () => engineSkills.create());
    document.getElementById('addVaultBtn').addEventListener('click', () => engineVault.create());
    document.getElementById('saveBudgetSettingsBtn').addEventListener('click', () => budgetEngine.updateSettings());
    document.getElementById('addExpenseBtn').addEventListener('click', () => budgetEngine.log());
    document.getElementById('resetBudgetBtn').addEventListener('click', () => budgetEngine.hardReset());
    document.getElementById('hSelect').addEventListener('change', (e) => budgetEngine.viewHistory(e.target.value));
    document.getElementById('authorizeGodBtn').addEventListener('click', () => {
        godEngine.authorize();
        godModeDirty = false; // Reset on save
    });
    document.getElementById('gIn').addEventListener('input', () => {
        godModeDirty = true;
    });

    // Budget History Download
    document.getElementById('downloadMonthlyBudgetBtn').addEventListener('click', () => {
        const toolbar = document.getElementById('budgetDownloadToolbar');
        const format = document.getElementById('budgetDownloadFormat').value;
        if (toolbar.dataset.key) {
            budgetEngine.downloadHistory(toolbar.dataset.key, format);
        }
    });

    // Custom Modal Actions
    document.getElementById('modalConfirmBtn').addEventListener('click', () => handleModalAction(true));
    document.getElementById('modalCancelBtn').addEventListener('click', () => handleModalAction(false));
    
    // Close modal on escape key
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && document.getElementById('customConfirmModal').style.display === 'flex') {
            handleModalAction(false);
        }
    });

    // Custom Modal Actions
    document.getElementById('modalConfirmBtn').addEventListener('click', () => handleModalAction(true));
    document.getElementById('modalCancelBtn').addEventListener('click', () => handleModalAction(false));

    // Import/Export
    // Home Actions (Import/Export)
    document.getElementById('exportFullBtn').addEventListener('click', () => exportGranular('FULL'));
    document.getElementById('importFullInput').addEventListener('change', (e) => {
        if (e.target.files.length) importGranular(e.target.files[0], 'FULL');
    });

    document.querySelectorAll('.sectional-export').forEach(btn => {
        btn.addEventListener('click', () => exportGranular(btn.dataset.section));
    });

    document.querySelectorAll('.sectional-import').forEach(input => {
        input.addEventListener('change', (e) => {
            if (e.target.files.length) importGranular(e.target.files[0], input.dataset.section);
        });
    });

    // SCROLL ANIMATION
    const nav = document.querySelector('nav');
    let lastScrollY = window.scrollY;
    window.addEventListener('scroll', () => {
        if (window.scrollY > lastScrollY && window.scrollY > 50) {
            nav.classList.add('nav-hidden');
        } else {
            nav.classList.remove('nav-hidden');
        }
        lastScrollY = window.scrollY;
    });

});

// --- INITIALIZE AUTH AFTER EVERYTHING IS LOADED ---
onAuthStateChanged(auth, (user) => {
    clearStatus();
    if (user) {
        currentUser = user;
        showView('todo-view');
        if (navEngine) navEngine.switch('home', document.getElementById('nav-home'));
        setupFirestoreSync(user.uid);
        updateProfileUI(user);
    } else {
        currentUser = null;
        showView('auth-view');
        state = {
            tasks: [],
            skills: [],
            skillsDone: [],
            vault: [],
            vaultDone: [],
            budget: {}, 
            bLimit: {},
            bRoll: true,
            god: [],
            godDone: [],
            lastDate: "",
            appTitle: "DISCIPLINE DASHBOARD",
            confirmPrefs: {
                skills: true,
                vault: true,
                trackerReset: true,
                budgetReset: true,
                godDelete: true,
                linkDelete: true
            }
        };
        renderAll();
        if (unsubscribe) unsubscribe();
        document.querySelectorAll('input[type="file"]').forEach(input => input.value = "");
    }
});