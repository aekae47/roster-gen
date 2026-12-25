import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  UserPlus, Lock, Unlock, Sun, Moon, 
  ChevronLeft, ChevronRight, ChevronDown, FileText, 
  Trash2, Check, X, Eraser, BarChart3, PieChart, Copy,
  Calendar, Table, Printer, Archive, ArchiveRestore, History
} from 'lucide-react';
import { initializeApp } from "firebase/app";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, onSnapshot, setDoc, getDoc } from "firebase/firestore";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

const cn = (...inputs) => twMerge(clsx(inputs));

const PASTEL_COLORS = [
  '#FFB3BA', '#FFDFBA', '#FFFFBA', '#BAFFC9', '#BAE1FF', 
  '#E2F0CB', '#FFDAC1', '#E0BBE4', '#957DAD', '#D291BC', 
  '#FEC8D8', '#FF9AA2', '#C7CEEA', '#B5EAD7', '#FF9CEE'
];

const CATEGORIES = {
  faculty: { label: 'Faculty', rank: 1, color: 'text-rose-500' },
  senior_pg: { label: 'Senior PG', rank: 2, color: 'text-emerald-500' },
  junior_pg: { label: 'Junior PG', rank: 3, color: 'text-blue-500' }
};

const firebaseConfig = {
    apiKey: "AIza" + "SyCwPvJoEU4P7hsTjMOnjFdjirlOXUg1FTA",
    authDomain: "dutyroster1-92765.firebaseapp.com",
    projectId: "dutyroster1-92765",
    storageBucket: "dutyroster1-92765.firebasestorage.app",
    messagingSenderId: "80624615508",
    appId: "1:80624615508:web:39e018bb5ef0debac82dc1",
};

const app = initializeApp(firebaseConfig);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const auth = getAuth(app);

const formatDateKey = (date) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const year = parts.find(p => p.type === 'year').value;
  const month = parts.find(p => p.type === 'month').value;
  const day = parts.find(p => p.type === 'day').value;
  return `${year}-${month}-${day}`;
};

const createKolkataDate = (year, month, day) => {
  return new Date(Date.UTC(year, month, day, 6, 30, 0));
};

const escapeCSV = (val) => {
  if (val === null || val === undefined) return '';
  return String(val).replace(/"/g, '""');
};

export default function RosterGen() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [doctors, setDoctors] = useState([]);
  const [assignments, setAssignments] = useState({});
  const [notes, setNotes] = useState({});
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  
  const [user, setUser] = useState(null);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  const [isLocked, setIsLocked] = useState(true);
  const [selectedTool, setSelectedTool] = useState(null);
  const [editingDay, setEditingDay] = useState(null);
  const [showDocManager, setShowDocManager] = useState(false);
  const [pickingColorFor, setPickingColorFor] = useState(null); 
  const [toast, setToast] = useState(null);
  const [viewMode, setViewMode] = useState('calendar');
  const [quickAddInput, setQuickAddInput] = useState('');
  const [quickAddDocId, setQuickAddDocId] = useState(null);
  const [quickAddDates, setQuickAddDates] = useState([]);
  const [isQuickAssignOpen, setIsQuickAssignOpen] = useState(false);
  const [showArchivedStaff, setShowArchivedStaff] = useState(false);
  const [showArchivedInEditor, setShowArchivedInEditor] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [changelogEntries, setChangelogEntries] = useState([]);
  const [changelogLoading, setChangelogLoading] = useState(false);
  const [changelogFilter, setChangelogFilter] = useState('cycle');
  const [changelogDoctor, setChangelogDoctor] = useState('all');
  const [editingReasonId, setEditingReasonId] = useState(null);
  const [reasonDraft, setReasonDraft] = useState('');

  const getDutyCycleKey = () => {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', hour12: false
    });
    const parts = formatter.formatToParts(now);
    let year = parseInt(parts.find(p => p.type === 'year').value, 10);
    let month = parseInt(parts.find(p => p.type === 'month').value, 10) - 1; // 0-indexed
    let day = parseInt(parts.find(p => p.type === 'day').value, 10);
    const hour = parseInt(parts.find(p => p.type === 'hour').value, 10);

    if (hour < 9) {
      day--;
      if (day < 1) {
        month--;
        if (month < 0) {
          month = 11;
          year--;
        }
        day = new Date(year, month + 1, 0).getDate();
      }
    }
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  const todayDocs = useMemo(() => {
    const key = getDutyCycleKey();
    const ids = assignments[key] || [];
    return ids.map(id => doctors.find(doc => doc.id === id)).filter(Boolean)
      .sort((a, b) => CATEGORIES[a.category].rank - CATEGORIES[b.category].rank);
  }, [assignments, doctors]);

  const toastTimeoutRef = useRef(null);
  const quickAddInputRef = useRef(null);
  const calendarContainerRef = useRef(null);
  const tableViewRef = useRef(null);
  const quickAssignRef = useRef(null);
  const touchStartRef = useRef(null);
  const justSwipedRef = useRef(false);
  const lastSavedRef = useRef({ doctors: [], assignments: {}, notes: {}, ready: false });

  const shiftCycle = (delta) => {
    setCurrentDate(prev => {
      const d = new Date(prev);
      d.setMonth(d.getMonth() + delta);
      return d;
    });
  };

  const handleCalendarTouchStart = (e) => {
    justSwipedRef.current = false;
    if (e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleCalendarTouchEnd = (e) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) >= 80 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      justSwipedRef.current = true;
      shiftCycle(dx < 0 ? 1 : -1);
      setTimeout(() => {
        justSwipedRef.current = false;
      }, 300);
    }
  };

  // Deselect drag tool when clicking/tapping outside calendar and quick assign palette
  useEffect(() => {
    if (!selectedTool) return;

    const handlePointerDownOutside = (e) => {
      const isInsideCalendar = calendarContainerRef.current?.contains(e.target);
      const isInsideTable = tableViewRef.current?.contains(e.target);
      const isInsideQuickAssign = quickAssignRef.current?.contains(e.target);

      if (!isInsideCalendar && !isInsideTable && !isInsideQuickAssign) {
        setSelectedTool(null);
      }
    };

    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [selectedTool]);

  // 1. Initial Load from Cache (Immediate)
  useEffect(() => {
    try {
      const cached = localStorage.getItem('roster_cache');
      if (cached) {
        const { doctors: d, assignments: a, notes: n, lastUpdated: lu } = JSON.parse(cached);
        setDoctors(d || []);
        setAssignments(a || {});
        setNotes(n || {});
        setLastUpdated(lu || null);
      }
    } catch (err) {
      console.error("Local cache corrupt, clearing cache:", err);
      localStorage.removeItem('roster_cache');
      setToast({ error: true, message: "Local cache corrupt. Resetting cache." });
      setTimeout(() => setToast(null), 4000);
    }
  }, []);

  // 2. Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsLocked(!currentUser);
      if (currentUser) setShowLoginModal(false);
    });
    return () => unsubscribe();
  }, []);

  // 3. Live Sync and Update Cache
  useEffect(() => {
    const rosterRef = doc(db, "rosters", "main_roster");
    return onSnapshot(rosterRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setDoctors(data.doctors || []);
        setAssignments(data.assignments || {});
        setNotes(data.notes || {});
        setLastUpdated(data.lastUpdated || null);
        lastSavedRef.current = {
          doctors: data.doctors || [],
          assignments: data.assignments || {},
          notes: data.notes || {},
          ready: true
        };
        // Save to LocalStorage for next visit
        localStorage.setItem('roster_cache', JSON.stringify(data));
      }
    }, (error) => {
      console.error("Firestore sync failed:", error);
      setToast({ error: true, message: "Sync failed. Working offline." });
      setTimeout(() => setToast(null), 4000);
    });
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      await signInWithEmailAndPassword(auth, email, password);
      setEmail(''); setPassword('');
    } catch (err) { setAuthError('Invalid credentials.'); }
  };

  const handleLogout = () => signOut(auth);

  // 4. Live Sync Changelog (only while modal is open)
  useEffect(() => {
    if (!showChangelog) return;
    setChangelogLoading(true);
    const logRef = doc(db, "rosters", "changelog");
    return onSnapshot(logRef, (snap) => {
      if (snap.exists()) {
        setChangelogEntries(snap.data().entries || []);
      } else {
        setChangelogEntries([]);
      }
      setChangelogLoading(false);
    }, (error) => {
      console.error("Changelog sync failed:", error);
      setChangelogLoading(false);
    });
  }, [showChangelog]);

  const computeChangelogDiff = (prev, next, actorEmail) => {
    const nameById = {};
    for (const d of (prev.doctors || [])) nameById[d.id] = d.name;
    for (const d of (next.doctors || [])) nameById[d.id] = d.name;
    const getName = (id) => nameById[id] || id;

    const allDates = new Set([
      ...Object.keys(prev.assignments || {}),
      ...Object.keys(next.assignments || {}),
      ...Object.keys(prev.notes || {}),
      ...Object.keys(next.notes || {}),
    ]);

    const timestamp = new Date().toISOString();
    const entries = [];
    let idx = 0;

    for (const dateKey of Array.from(allDates).sort()) {
      const prevIds = (prev.assignments || {})[dateKey] || [];
      const nextIds = (next.assignments || {})[dateKey] || [];
      const removed = prevIds.filter(id => !nextIds.includes(id));
      const added = nextIds.filter(id => !prevIds.includes(id));

      if (removed.length > 0 && added.length > 0) {
        entries.push({
          id: `${Date.now()}_${idx++}`,
          timestamp,
          by: actorEmail,
          dateKey,
          type: 'replace',
          fromDocIds: removed,
          toDocIds: added,
          summary: `${removed.map(getName).join(', ')} → ${added.map(getName).join(', ')}`,
          reason: ''
        });
      } else if (added.length > 0) {
        entries.push({
          id: `${Date.now()}_${idx++}`,
          timestamp,
          by: actorEmail,
          dateKey,
          type: 'add',
          fromDocIds: [],
          toDocIds: added,
          summary: `Added ${added.map(getName).join(', ')}`,
          reason: ''
        });
      } else if (removed.length > 0) {
        entries.push({
          id: `${Date.now()}_${idx++}`,
          timestamp,
          by: actorEmail,
          dateKey,
          type: 'remove',
          fromDocIds: removed,
          toDocIds: [],
          summary: `Removed ${removed.map(getName).join(', ')}`,
          reason: ''
        });
      }

      const prevNote = String((prev.notes || {})[dateKey] || '').trim();
      const nextNote = String((next.notes || {})[dateKey] || '').trim();
      if (prevNote !== nextNote) {
        entries.push({
          id: `${Date.now()}_${idx++}`,
          timestamp,
          by: actorEmail,
          dateKey,
          type: 'note',
          fromDocIds: [],
          toDocIds: [],
          summary: nextNote ? `Note: "${nextNote}"` : 'Cleared note',
          reason: ''
        });
      }
    }

    return entries;
  };

  const saveToCloud = async (updates = {}) => {
    if (!user) return;
    try {
      const rosterRef = doc(db, "rosters", "main_roster");
      const nextDoctors = updates.doctors || doctors;
      const nextAssignments = updates.assignments || assignments;
      const nextNotes = updates.notes || notes;
      const prevSnapshot = lastSavedRef.current;

      const payload = {
        doctors: nextDoctors,
        assignments: nextAssignments,
        notes: nextNotes,
        startDay: 26,
        lastUpdated: new Date().toISOString()
      };
      await setDoc(rosterRef, payload, { merge: true });

      const diffEntries = prevSnapshot.ready
        ? computeChangelogDiff(
            prevSnapshot,
            { doctors: nextDoctors, assignments: nextAssignments, notes: nextNotes },
            user.email || 'unknown'
          )
        : [];

      lastSavedRef.current = {
        doctors: nextDoctors,
        assignments: nextAssignments,
        notes: nextNotes,
        ready: true
      };

      if (diffEntries.length > 0) {
        const logRef = doc(db, "rosters", "changelog");
        const snap = await getDoc(logRef);
        const existing = snap.exists() ? (snap.data().entries || []) : [];
        const merged = [...diffEntries, ...existing].slice(0, 500);
        await setDoc(logRef, { entries: merged }, { merge: true });
      }
    } catch (e) { console.error("Error saving data: ", e); }
  };

  const handleSaveReason = async (entryId) => {
    if (!user) return;
    try {
      const updated = changelogEntries.map(e =>
        e.id === entryId ? { ...e, reason: reasonDraft.trim() } : e
      );
      setChangelogEntries(updated);
      setEditingReasonId(null);
      setReasonDraft('');
      const logRef = doc(db, "rosters", "changelog");
      await setDoc(logRef, { entries: updated }, { merge: true });
    } catch (e) { console.error("Error saving reason: ", e); }
  };

  const cycle = useMemo(() => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    }).formatToParts(currentDate);
    const currentYear = parseInt(parts.find(p => p.type === 'year').value, 10);
    const currentMonth = parseInt(parts.find(p => p.type === 'month').value, 10) - 1;
    const currentDay = parseInt(parts.find(p => p.type === 'day').value, 10);

    let startMonth = currentMonth;
    let startYear = currentYear;
    if (currentDay < 26) {
      startMonth--;
      if (startMonth < 0) { startMonth = 11; startYear--; }
    }

    const dates = [];
    let curYear = startYear;
    let curMonth = startMonth;
    let curDay = 26;

    let endMonth = startMonth + 1;
    let endYear = startYear;
    if (endMonth > 11) { endMonth = 0; endYear++; }

    while (true) {
      dates.push(createKolkataDate(curYear, curMonth, curDay));
      if (curYear === endYear && curMonth === endMonth && curDay === 25) {
        break;
      }
      curDay++;
      const daysInMonth = new Date(curYear, curMonth + 1, 0).getDate();
      if (curDay > daysInMonth) {
        curDay = 1;
        curMonth++;
        if (curMonth > 11) {
          curMonth = 0;
          curYear++;
        }
      }
    }

    const startDate = createKolkataDate(startYear, startMonth, 26);
    const endDate = createKolkataDate(endYear, endMonth, 25);

    return { startDate, endDate, dates };
  }, [currentDate]);

  const exportCSV = () => {
    let csv = "Date,Day,Note,Assigned Doctors\n";
    cycle.dates.forEach(date => {
      const dateKey = formatDateKey(date);
      const dateStr = date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
      const dayStr = date.toLocaleString('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' });
      const noteStr = notes[dateKey] || (date.getDay() === 0 ? getDayUnit(date) : "") || "";
      const docs = (assignments[dateKey] || [])
        .map(id => doctors.find(d => d.id === id)?.name)
        .filter(Boolean)
        .join(" & ");
      csv += `"${escapeCSV(dateStr)}","${escapeCSV(dayStr)}","${escapeCSV(noteStr)}","${escapeCSV(docs)}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `Duty_Roster_${cycle.startDate.toLocaleString('default', {month:'short'})}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getDocStatsInCycle = (docId) => {
    let count = 0, suns = 0;
    cycle.dates.forEach(date => {
      const key = formatDateKey(date);
      if ((assignments[key] || []).includes(docId)) {
        count++;
        if (date.getDay() === 0) suns++;
      }
    });
    return { count, suns };
  };

  const getDayUnit = (date) => {
    const day = date.getDay();
    if (day === 1 || day === 3 || day === 5) return "Unit 1";
    if (day === 2 || day === 4 || day === 6) return "Unit 2";
    if (day === 0) {
      const ref = createKolkataDate(2026, 3, 19); // April 19, 2026 is Unit 1
      const diffWeeks = Math.floor(Math.round((date - ref) / 86400000) / 7);
      return (Math.abs(diffWeeks) % 2 === 0) ? "Unit 1" : "Unit 2";
    }
    return "";
  };

  const cycleStats = useMemo(() => {
    let u1 = 0, u1S = 0, u2 = 0, u2S = 0;
    cycle.dates.forEach(d => {
      const u = getDayUnit(d);
      const isS = d.getDay() === 0;
      if (u === "Unit 1") { u1++; if (isS) u1S++; }
      else if (u === "Unit 2") { u2++; if (isS) u2S++; }
    });
    return { u1, u1S, u2, u2S };
  }, [cycle.dates]);

  const showAssignmentToast = (docId, newAssignments) => {
    let count = 0;
    let suns = 0;
    cycle.dates.forEach(date => {
      const key = formatDateKey(date);
      if ((newAssignments[key] || []).includes(docId)) {
        count++;
        if (date.getDay() === 0) suns++;
      }
    });
    const doc = doctors.find(d => d.id === docId);
    if (doc) {
      setToast({ docName: doc.name, count, suns });
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      toastTimeoutRef.current = setTimeout(() => {
        setToast(null);
      }, 2500);
    }
  };

  // --- Quick Add Logic ---
  const focusQuickAddInput = () => {
    setTimeout(() => {
      if (quickAddInputRef.current) {
        quickAddInputRef.current.focus();
      }
    }, 50);
  };

  const quickAddSuggestions = useMemo(() => {
     if (!quickAddInput.trim()) return [];
     if (!quickAddDocId) {
        return doctors.filter(d => !d.archived && (d.name.toLowerCase().includes(quickAddInput.toLowerCase()) || (d.longName && d.longName.toLowerCase().includes(quickAddInput.toLowerCase())))).slice(0, 5);
     } else {
        return cycle.dates.filter(d => d.getDate().toString().startsWith(quickAddInput.trim())).slice(0, 5);
     }
  }, [quickAddInput, quickAddDocId, doctors, cycle.dates]);

  const handleQuickAddAssign = () => {
    if (!quickAddDocId || quickAddDates.length === 0) return;
    const newAssigns = { ...assignments };
    quickAddDates.forEach(dateKey => {
      const current = newAssigns[dateKey] || [];
      if (!current.includes(quickAddDocId) && current.length < 3) {
         newAssigns[dateKey] = [...current, quickAddDocId];
      }
    });
    setAssignments(newAssigns);
    saveToCloud({ assignments: newAssigns });
    showAssignmentToast(quickAddDocId, newAssigns);
    setQuickAddDates([]);
    setQuickAddInput('');
    focusQuickAddInput();
  };

  const handleQuickAddSubmit = (e) => {
    e.preventDefault();
    if (!quickAddDocId) {
      if (quickAddSuggestions.length > 0) {
        setQuickAddDocId(quickAddSuggestions[0].id);
        setQuickAddInput('');
        focusQuickAddInput();
      }
    } else {
      if (quickAddInput.trim() !== '') {
        if (quickAddSuggestions.length > 0) {
          const match = quickAddSuggestions[0];
          const key = formatDateKey(match);
          if (!quickAddDates.includes(key)) {
            setQuickAddDates(prev => [...prev, key]);
          }
          setQuickAddInput('');
          focusQuickAddInput();
        }
      } else if (quickAddDates.length > 0) {
        handleQuickAddAssign();
      }
    }
  };

  const handleQuickAddInputChange = (e) => {
    const val = e.target.value;
    if (quickAddDocId) {
      if (val.endsWith(',') || val.endsWith(' ')) {
        const dateNumStr = val.slice(0, -1).trim();
        if (dateNumStr) {
          const match = cycle.dates.find(d => d.getDate().toString() === dateNumStr);
          if (match) {
            const key = formatDateKey(match);
            if (!quickAddDates.includes(key)) {
              setQuickAddDates(prev => [...prev, key]);
            }
          }
        }
        setQuickAddInput('');
        return;
      }
    }
    setQuickAddInput(val);
  };

  const handleQuickAddKeyDown = (e) => {
    if (e.key === 'Backspace' && quickAddInput === '') {
      if (quickAddDocId && quickAddDates.length === 0) {
        setQuickAddDocId(null);
        focusQuickAddInput();
      } else if (quickAddDates.length > 0) {
        setQuickAddDates(quickAddDates.slice(0, -1));
        focusQuickAddInput();
      }
    }
  };

  const clearQuickAdd = () => {
     setQuickAddDocId(null);
     setQuickAddDates([]);
     setQuickAddInput('');
     focusQuickAddInput();
  };
  // -----------------------

  const handleCellClick = (dateObj, dateKey) => {
    if (isLocked || justSwipedRef.current) return;
    if (selectedTool === 'eraser') {
      const newAssigns = { ...assignments };
      const deletedDocs = newAssigns[dateKey] || [];
      newAssigns[dateKey] = []; // Use empty array instead of delete so Firebase overwrites it
      setAssignments(newAssigns);
      saveToCloud({ assignments: newAssigns });
      if (deletedDocs.length > 0) {
         showAssignmentToast(deletedDocs[0], newAssigns);
      }
    } else if (selectedTool) {
      const current = assignments[dateKey] || [];
      if (current.includes(selectedTool)) {
        const newAssigns = { ...assignments, [dateKey]: current.filter(id => id !== selectedTool) };
        setAssignments(newAssigns);
        saveToCloud({ assignments: newAssigns });
        showAssignmentToast(selectedTool, newAssigns);
      } else if (current.length < 3) {
        const newAssigns = { ...assignments, [dateKey]: [...current, selectedTool] };
        setAssignments(newAssigns);
        saveToCloud({ assignments: newAssigns });
        showAssignmentToast(selectedTool, newAssigns);
      }
    } else { setEditingDay({ dateKey, dateObj }); }
  };

  const toggleDocAssignment = (docId) => {
    if (!editingDay) return;
    const dateKey = editingDay.dateKey;
    let current = assignments[dateKey] || [];
    current = current.includes(docId) ? current.filter(id => id !== docId) : (current.length < 3 ? [...current, docId] : current);
    const newAssigns = { ...assignments, [dateKey]: current };
    setAssignments(newAssigns);
    showAssignmentToast(docId, newAssigns);
  };

  const handleDeleteDoctor = (docId) => {
    setDoctors(doctors.filter(d => d.id !== docId));
    const newAssigns = { ...assignments };
    let changed = false;
    Object.keys(newAssigns).forEach(key => {
      if (newAssigns[key].includes(docId)) {
        newAssigns[key] = newAssigns[key].filter(id => id !== docId);
        changed = true;
      }
    });
    if (changed) {
      setAssignments(newAssigns);
    }
  };

  const handleToggleArchiveDoctor = (docId) => {
    setDoctors(doctors.map(d => d.id === docId ? { ...d, archived: !d.archived } : d));
  };

  const renderTableView = () => {
    const todayKey = getDutyCycleKey();
    
    // Determine end month if different from start month for the header
    const startMonthStr = cycle.startDate.toLocaleString('default', { month: 'short' }).toUpperCase();
    const endMonthStr = cycle.endDate.toLocaleString('default', { month: 'short' }).toUpperCase();
    const monthHeader = startMonthStr === endMonthStr ? startMonthStr : `${startMonthStr} - ${endMonthStr}`;
    const yearStr = cycle.endDate.getFullYear();

    return (
      <div className="w-full bg-white dark:bg-gray-900 rounded-2xl overflow-hidden shadow-2xl border border-gray-200 dark:border-gray-800 print:shadow-none print:border-none print-table-container print:rounded-none flex flex-col print:bg-white print:m-0 print:p-0">
        
        {/* Print Header */}
        <div className="hidden print:flex items-center justify-center gap-4 mb-2 mt-0">
          <img src="/logo.png" alt="Logo" className="w-12 h-12 object-contain" />
          <div className="text-center">
            <h1 className="text-[16pt] font-extrabold text-[#005a32] tracking-wide" style={{ fontFamily: 'Montserrat, sans-serif' }}>DEPARTMENT OF GENERAL MEDICINE &ndash; OHRC</h1>
            <h2 className="text-[10pt] text-black mt-1 uppercase font-bold" style={{ fontFamily: 'Montserrat, sans-serif' }}>DUTY ROSTER FOR THE MONTH OF {monthHeader} {yearStr}</h2>
          </div>
        </div>

        <table className="w-full text-left print-table" style={{ fontFamily: 'Montserrat, sans-serif' }}>
          <thead>
            <tr className="bg-gray-100 dark:bg-gray-800 text-[10px] uppercase text-gray-500 print:bg-transparent print:text-black print:border-b print:border-black print:text-[11pt]">
              <th className="p-2 border-b border-gray-200 dark:border-gray-700 w-10 print:border-black print:px-1 print:py-0.5 text-center font-normal italic print:italic">S.No.</th>
              <th className="p-2 border-b border-gray-200 dark:border-gray-700 w-14 print:border-black print:px-1 print:py-0.5 font-normal italic print:italic whitespace-nowrap">Date</th>
              <th className="p-2 border-b border-gray-200 dark:border-gray-700 w-14 print:border-black print:px-1 print:py-0.5 font-normal italic print:italic whitespace-nowrap">Day</th>
              <th className="p-2 border-b border-gray-200 dark:border-gray-700 print:border-black print:px-1 print:py-0.5 font-normal italic print:italic">Faculty</th>
              <th className="p-2 border-b border-gray-200 dark:border-gray-700 print:border-black print:px-1 print:py-0.5 font-normal italic print:italic">PG</th>
            </tr>
          </thead>
          <tbody>
            {cycle.dates.map((date, index) => {
              const dateKey = formatDateKey(date);
              const isToday = dateKey === todayKey;
              const assignedDocs = (assignments[dateKey] || []).map(id => doctors.find(d => d.id === id)).filter(Boolean);
              
              const fac = assignedDocs.filter(d => d.category === 'faculty');
              const pgs = assignedDocs.filter(d => d.category === 'senior_pg' || d.category === 'junior_pg').sort((a, b) => a.category === 'senior_pg' ? -1 : 1);
              const isSun = date.getDay() === 0;
              const dayStr = date.toLocaleString('default', { weekday: 'short' });
              const unitStr = isSun ? (getDayUnit(date) === 'Unit 1' ? ' (I)' : (getDayUnit(date) === 'Unit 2' ? ' (II)' : '')) : '';
              
              // Determine row background, separating screen and print explicitly
              let screenBg = "bg-white dark:bg-gray-900";
              let printBg = "print:bg-white print:!bg-white";
              
              if ([1, 3, 5].includes(date.getDay())) {
                 screenBg = "bg-blue-50/60 dark:bg-blue-900/10"; // Light blue for MWF
                 printBg = "print:bg-[#ebf4ff] print:!bg-[#ebf4ff]";
              } else if (isSun) {
                 screenBg = "bg-red-50 dark:bg-red-900/20"; // Light red for Sunday
                 printBg = "print:bg-[#fff0f0] print:!bg-[#fff0f0]";
              }
              
              if (isToday) {
                 screenBg = "bg-amber-100 dark:bg-amber-900/30"; // Today highlight only for screen
              }
              
              const rowBg = `${screenBg} ${printBg}`;
              
              return (
                <tr key={dateKey} onClick={() => handleCellClick(date, dateKey)} className={cn("border-b border-gray-100 dark:border-gray-800/50 transition-colors group print:border-none", rowBg, !isLocked && "cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800")}>
                  
                  {/* S.No. */}
                  <td className="p-2 align-middle print:py-[2px] print:px-1 text-center">
                     <span className="text-xs text-gray-500 print:text-black print:text-[10pt] font-sans italic">{index + 1}</span>
                  </td>
                  
                  {/* Date */}
                  <td className="p-2 align-middle print:py-[2px] print:px-1">
                     <span className={cn("text-xs font-mono print:text-[11pt] print:font-sans text-gray-700 dark:text-gray-300 print:text-black", isSun && "font-bold")}>
                        <span className="font-bold">{date.getDate().toString().padStart(2, '0')}</span>-{String(date.getMonth() + 1).padStart(2, '0')}
                     </span>
                  </td>
                  
                  {/* Day */}
                  <td className="p-2 align-middle print:py-[2px] print:px-1 whitespace-nowrap">
                     <span className={cn("text-[10px] uppercase print:text-[11pt] print:capitalize print:font-sans text-gray-600 print:text-black", isSun && "font-bold text-red-500")}>
                        {dayStr}<span className="inline whitespace-nowrap">{unitStr}</span>
                     </span>
                  </td>
                  
                  {/* Faculty */}
                  <td className="p-2 align-middle border-l border-gray-50 dark:border-gray-800/30 print:border-none print:py-[1px] print:px-1">
                    <div className="flex flex-wrap gap-1 print:gap-0">
                      {fac.map((d, i) => <span key={d.id} className="print-doc-badge text-[11px] font-bold shadow-sm print:uppercase print:text-[9.5pt]" style={{ '--doc-bg': d.archived ? '#e5e7eb' : d.color + '99', backgroundColor: 'var(--doc-bg)', color: d.archived ? '#6b7280' : '#000', padding: '1px 5px', borderRadius: '4px', fontFamily: '"PT Sans Narrow", sans-serif' }}>{(d.longName || d.name)}{i < fac.length - 1 ? <span className="hidden print:inline">,&nbsp;</span> : ''}</span>)}
                    </div>
                  </td>
                  
                  {/* PG */}
                  <td className="p-2 align-middle border-l border-gray-50 dark:border-gray-800/30 print:border-none print:py-[1px] print:px-1">
                    <div className="flex flex-wrap gap-1 print:gap-0">
                      {pgs.map((d, i) => <span key={d.id} className="print-doc-badge text-[11px] font-bold shadow-sm print:uppercase print:text-[9.5pt]" style={{ '--doc-bg': d.archived ? '#e5e7eb' : d.color + '99', backgroundColor: 'var(--doc-bg)', color: d.archived ? '#6b7280' : '#000', padding: '1px 5px', borderRadius: '4px', fontFamily: '"PT Sans Narrow", sans-serif' }}>{(d.longName || d.name)}{i < pgs.length - 1 ? <span className="hidden print:inline">,&nbsp;</span> : ''}</span>)}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {/* Print Footer */}
        <div className="hidden print:flex justify-end items-end mt-8 pt-4 px-12 pb-2">
           <div className="text-center">
             <div className="w-56 border-t border-black mb-1 mx-auto"></div>
             <p className="font-bold text-[10pt]" style={{ fontFamily: 'Montserrat, sans-serif' }}>DR. SUHAIL BIN AHMED</p>
             <p className="text-[10pt]" style={{ fontFamily: 'Montserrat, sans-serif' }}>PROFESSOR & HOD</p>
           </div>
        </div>
      </div>
    );
  };

  const renderCalendarGrid = () => {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    let offset = cycle.dates[0].getDay() - 1;
    if (offset < 0) offset = 6;
    const todayKey = getDutyCycleKey();

    return (
      <div className="grid grid-cols-7 gap-px md:gap-0.5 bg-white/10 dark:bg-black/10">
        {days.map(d => (
          <div key={d} className="text-center text-[10px] font-bold uppercase text-gray-500 py-1 bg-white/80 dark:bg-gray-800/80">{d}</div>
        ))}
        {Array(offset).fill(0).map((_, i) => <div key={`off-${i}`} className="bg-white/50 dark:bg-gray-800/50"/>)}
        {cycle.dates.map(date => {
          const dateKey = formatDateKey(date);
          const isSun = date.getDay() === 0;
          const isMWF = [1, 3, 5].includes(date.getDay());
          const isToday = dateKey === todayKey;
          const assignedDocs = (assignments[dateKey] || [])
            .map(id => doctors.find(d => d.id === id)).filter(Boolean)
            .sort((a, b) => CATEGORIES[a.category].rank - CATEGORIES[b.category].rank);
          const fac = assignedDocs.filter(d => d.category === 'faculty');
          const pgs = assignedDocs.filter(d => d.category !== 'faculty');
          const note = notes[dateKey] ?? (date.getDay() === 0 ? getDayUnit(date) : "");

          let cellBg = "bg-white/90 dark:bg-gray-900/80";
          if (isSun) cellBg = "bg-red-50/70 dark:bg-red-900/20";
          else if (isMWF) cellBg = "bg-indigo-50/40 dark:bg-indigo-900/20";

          return (
            <div key={dateKey} onClick={() => handleCellClick(date, dateKey)}
              className={cn("min-h-[85px] p-0.5 flex flex-col items-center relative transition-all border-b border-r border-gray-200/50 dark:border-gray-700/50", cellBg, !isLocked && "cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/30", isToday && "ring-2 ring-amber-400 z-10 shadow-lg")}>
              <span className={cn("text-[15px] leading-none mb-0.5 select-none", isSun ? "text-red-500" : "text-gray-700 dark:text-gray-300")} style={{ fontFamily: '"Archivo Black", sans-serif' }}>
                {date.getDate()}
              </span>
              <div className="flex flex-col gap-px w-full">
                {fac.length > 0 ? (
                  fac.map(doc => (
                    <div key={doc.id} style={{ backgroundColor: doc.archived ? '#e5e7eb' : doc.color + '99', fontFamily: '"PT Sans Narrow", sans-serif', fontWeight: 700 }} className={cn("text-[10px] px-0.5 py-px rounded-[2px] text-center leading-[1.1] break-words shadow-sm backdrop-blur-sm", doc.archived ? "text-gray-500 dark:bg-gray-600/60 dark:text-gray-300" : "text-gray-900")}>
                      {doc.name}
                    </div>
                  ))
                ) : pgs.length > 0 ? (
                  <div
                    aria-hidden="true"
                    style={{
                      fontFamily: '"PT Sans Narrow", sans-serif',
                      fontWeight: 700,
                      backgroundImage: 'repeating-linear-gradient(-45deg, transparent, transparent 3px, rgba(156, 163, 175, 0.28) 3px, rgba(156, 163, 175, 0.28) 5px)'
                    }}
                    className="text-[10px] px-0.5 py-px rounded-[2px] leading-[1.1] select-none bg-gray-200/60 dark:bg-gray-700/40 border border-gray-300/70 dark:border-gray-600/50"
                  >
                    &nbsp;
                  </div>
                ) : null}
                {pgs.map(doc => (
                  <div key={doc.id} style={{ backgroundColor: doc.archived ? '#e5e7eb' : doc.color + '99', fontFamily: '"PT Sans Narrow", sans-serif', fontWeight: 700 }} className={cn("text-[10px] px-0.5 py-px rounded-[2px] text-center leading-[1.1] break-words shadow-sm backdrop-blur-sm", doc.archived ? "text-gray-500 dark:bg-gray-600/60 dark:text-gray-300" : "text-gray-900")}>
                    {doc.name}
                  </div>
                ))}
              </div>
              {note && <div className="mt-auto text-[8px] text-gray-400 font-medium truncate w-full text-center pb-0.5">{note}</div>}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className={cn("print-root min-h-screen transition-all duration-300 font-sans", isDarkMode ? "dark bg-gray-900 text-gray-100" : "bg-slate-50 text-gray-800")}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Archivo+Black&family=Montserrat:ital,wght@0,400;0,700;0,800;1,400&family=PT+Sans+Narrow:wght@400;700&family=Source+Code+Pro:wght@600&display=swap');
        .custom-scrollbar::-webkit-scrollbar { height: 4px; width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 2px; }
        .dark .custom-scrollbar::-webkit-scrollbar-thumb { background: #475569; }
        @keyframes fadeInDown {
          from { opacity: 0; transform: translateY(-10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in-down { animation: fadeInDown 0.7s ease-out forwards; }
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in-up { animation: fadeInUp 0.3s ease-out forwards; }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        @media print {
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; font-family: 'Montserrat', sans-serif !important; }
          @page { size: letter portrait; margin: 0; }
          html, body, #root, .print-root { height: auto !important; min-height: 0 !important; margin: 0; padding: 0; background: white !important; background-color: white !important; box-sizing: border-box; }
          body { padding: 0.3in !important; }
          header, nav, .print-hide { display: none !important; }
          main { padding: 0 !important; margin: 0 !important; width: 100% !important; max-width: none !important; display: block; box-sizing: border-box; }
          .print-table { width: 100%; border-collapse: collapse; }
          .print-table th, .print-table td { padding-top: 3px !important; padding-bottom: 3px !important; font-size: 10pt !important; line-height: 1.3 !important; }
          .print-doc-badge { background-color: transparent !important; padding: 0 !important; font-weight: 700 !important; letter-spacing: -0.1px; box-shadow: none !important; }
        }
      `}</style>
      
      <header className="fixed top-0 w-full z-40 bg-white/80 dark:bg-gray-900/80 backdrop-blur-md border-b border-white/20 dark:border-gray-700 shadow-sm px-3 py-2 flex justify-between items-center print-hide">
        <div className="flex items-center gap-3">
          <div className="bg-gradient-to-tr from-blue-600 to-purple-600 text-white p-1.5 rounded-lg shadow-lg"><BarChart3 size={18} /></div>
          <h1 className="text-xl font-black tracking-tighter bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">RosterGen</h1>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => user ? handleLogout() : setShowLoginModal(true)} 
             className={cn("px-3 py-1 rounded-full text-[10px] font-bold flex items-center gap-1.5 transition-all shadow-sm border", isLocked ? "bg-red-50 text-red-600 border-red-100" : "bg-emerald-50 text-emerald-600 border-emerald-100")}>
            {isLocked ? <Lock size={12}/> : <Unlock size={12}/>} {isLocked ? "Admin Login" : "Logout"}
          </button>
          <button onClick={() => setIsDarkMode(!isDarkMode)} className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500">
            {isDarkMode ? <Sun size={18} className="text-amber-400"/> : <Moon size={18}/>}
          </button>
        </div>
      </header>

      <main className="relative z-10 pt-16 pb-24 px-2 max-w-5xl mx-auto">
        {viewMode === 'calendar' && todayDocs.length > 0 && (
          <div className="mb-4 animate-fade-in-down print-hide">
            <div className="flex items-center gap-3 overflow-x-auto custom-scrollbar pb-2 px-1 no-scrollbar">
              <div className="flex items-center gap-2 flex-shrink-0 bg-white/40 dark:bg-gray-800/40 backdrop-blur-md border border-white/20 dark:border-gray-700 rounded-xl px-3 py-2 shadow-sm">
                <div className="relative flex items-center justify-center w-2 h-2">
                  <div className="absolute w-full h-full rounded-full bg-emerald-500 animate-ping opacity-75" />
                  <div className="relative w-1.5 h-1.5 rounded-full bg-emerald-500" />
                </div>
                <h2 className="text-[9px] font-black uppercase tracking-widest text-gray-500 dark:text-gray-400 whitespace-nowrap">On Duty</h2>
              </div>
              
              <div className="flex gap-2">
                {todayDocs.map(doc => (
                  <div key={doc.id} className="flex items-center gap-2.5 bg-white/60 dark:bg-gray-800/60 backdrop-blur-md border border-white/20 dark:border-gray-700 rounded-xl px-3 py-1.5 shadow-sm hover:shadow-md transition-all flex-shrink-0">
                    <div className="w-1 h-5 rounded-full" style={{ backgroundColor: doc.color }} />
                    <div className="flex flex-col">
                      <span className={cn("text-[6px] font-black uppercase leading-none mb-0.5", CATEGORIES[doc.category].color)}>{CATEGORIES[doc.category].label}</span>
                      <span className="text-[11px] font-bold text-gray-700 dark:text-gray-200" style={{ fontFamily: '"PT Sans Narrow"', fontWeight: 700 }}>{doc.name}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-between items-center mb-4 px-1 print-hide">
          <div className="flex flex-col">
            <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-0.5">Current Cycle</span>
            <span className="text-xs font-black text-gray-700 dark:text-gray-200">{cycle.startDate.toLocaleString('default', { month: 'short', year: 'numeric' })}</span>
          </div>
          
          <div className="flex gap-3">
            <div className="flex items-center gap-2 bg-white dark:bg-gray-800 px-3 py-1.5 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700">
               <div className="flex flex-col items-center">
                 <span className="text-[7px] font-black uppercase text-rose-500 leading-none">Unit 1</span>
                 <span className="text-[11px] font-bold text-gray-700 dark:text-gray-200">{cycleStats.u1} <span className="text-[8px] text-gray-400">({cycleStats.u1S}S)</span></span>
               </div>
               <div className="w-px h-4 bg-gray-100 dark:bg-gray-700 mx-1" />
               <div className="flex flex-col items-center">
                 <span className="text-[7px] font-black uppercase text-emerald-500 leading-none">Unit 2</span>
                 <span className="text-[11px] font-bold text-gray-700 dark:text-gray-200">{cycleStats.u2} <span className="text-[8px] text-gray-400">({cycleStats.u2S}S)</span></span>
               </div>
            </div>
            
            <div className="flex gap-1 bg-white dark:bg-gray-800 rounded-full p-1 shadow-sm border border-gray-200 dark:border-gray-700 h-fit self-center">
               <button onClick={() => shiftCycle(-1)} className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700"><ChevronLeft size={16}/></button>
               <button onClick={() => shiftCycle(1)} className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700"><ChevronRight size={16}/></button>
            </div>
          </div>
        </div>

        <div
          ref={calendarContainerRef}
          onTouchStart={handleCalendarTouchStart}
          onTouchEnd={handleCalendarTouchEnd}
          className={cn(viewMode === 'table' ? 'hidden' : 'block', 'print-hide')}
        >
          <div className="bg-white/40 dark:bg-gray-900/40 backdrop-blur-xl border border-white/50 dark:border-gray-700 rounded-2xl overflow-hidden shadow-2xl">
              <div className="bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 py-3 text-center shadow-md">
                 <h2 className="text-white font-bold text-lg tracking-wide">{cycle.startDate.toLocaleString('default', { month: 'long' })} / {cycle.endDate.toLocaleString('default', { month: 'long' })}</h2>
                 <p className="text-[10px] text-white/80 font-mono">{cycle.endDate.getFullYear()}</p>
              </div>
              {renderCalendarGrid()}
          </div>
        </div>
        
        <div ref={tableViewRef} className={cn(viewMode === 'calendar' ? 'hidden print:block' : 'block')}>
          {renderTableView()}
        </div>

        {viewMode === 'calendar' && !isLocked && (
          <div ref={quickAssignRef} className="mt-6 bg-white/80 dark:bg-gray-800/80 rounded-2xl p-4 shadow-lg border border-white/20 dark:border-gray-700 print-hide">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setIsQuickAssignOpen(prev => !prev)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setIsQuickAssignOpen(prev => !prev);
                }
              }}
              className={cn("flex justify-between items-center cursor-pointer select-none", isQuickAssignOpen && "mb-3")}
            >
               <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-gray-400">
                 {isQuickAssignOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                 <span>Quick Assign</span>
               </div>
               {(isQuickAssignOpen || selectedTool === 'eraser') && (
                 <button
                   onClick={(e) => {
                     e.stopPropagation();
                     setSelectedTool(selectedTool === 'eraser' ? null : 'eraser');
                   }}
                   className={cn("px-2 py-1 rounded-md border flex items-center gap-1 text-[9px] font-bold transition-all", selectedTool === 'eraser' ? "bg-red-100 border-red-500 text-red-600" : "bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-500")}
                 >
                   <Eraser size={12} /> CLEAR
                 </button>
               )}
            </div>
            {isQuickAssignOpen && (
              <>
                <div className="space-y-4">
              {Object.keys(CATEGORIES).map(catKey => {
                const catDocs = doctors.filter(d => d.category === catKey && !d.archived);
                if (catDocs.length === 0) return null;
                return (
                  <div key={catKey}>
                    <div className={cn("text-[9px] font-black uppercase mb-1.5", CATEGORIES[catKey].color)}>{CATEGORIES[catKey].label}</div>
                    <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar">
                       {catDocs.map(doc => (
                        <button key={doc.id} onClick={() => setSelectedTool(selectedTool === doc.id ? null : doc.id)} style={{ backgroundColor: doc.color + '99' }} className={cn("h-8 min-w-[70px] px-2 rounded-lg border transition-all flex items-center justify-center flex-shrink-0", selectedTool === doc.id ? "border-blue-600 shadow-md transform scale-105" : "border-transparent opacity-90 hover:opacity-100")}>
                          <span className="text-[10px] text-gray-900 line-clamp-1 break-all" style={{ fontFamily: '"PT Sans Narrow", sans-serif', fontWeight: 700 }}>{doc.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            
            {/* Quick Add UI */}
            <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
               <div className="flex justify-between items-center mb-2">
                 <div className="text-[10px] font-bold uppercase text-gray-400">Quick Add</div>
                 {quickAddDocId && quickAddDates.length > 0 && (
                   <button onClick={handleQuickAddAssign} className="text-[9px] font-bold bg-blue-500 text-white px-2 py-0.5 rounded shadow-sm hover:bg-blue-600 transition-colors">ASSIGN ({quickAddDates.length})</button>
                 )}
               </div>
               <form onSubmit={handleQuickAddSubmit} className="relative">
                  <div className="flex flex-wrap items-center bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg p-1.5 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500 transition-all">
                    {quickAddDocId && (
                       <span className="flex items-center gap-1 bg-blue-100 text-blue-800 text-[10px] font-bold px-1.5 py-0.5 rounded m-0.5" style={{ fontFamily: '"PT Sans Narrow"' }}>
                         {doctors.find(d => d.id === quickAddDocId)?.name}
                       </span>
                    )}
                    {quickAddDates.map(dk => {
                       const match = cycle.dates.find(d => formatDateKey(d) === dk);
                       const displayStr = match ? `${match.getDate()}` : dk.split('-')[2];
                       return (
                         <span key={dk} className="flex items-center gap-1 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 text-[10px] font-bold px-1.5 py-0.5 rounded m-0.5">
                           {displayStr}
                         </span>
                       );
                    })}
                    <input 
                      ref={quickAddInputRef}
                      type="text" 
                      value={quickAddInput}
                      onChange={handleQuickAddInputChange}
                      onKeyDown={handleQuickAddKeyDown}
                      placeholder={quickAddDocId ? "Type dates (e.g. 14, 18)" : "Type doctor name..."}
                      className="flex-1 bg-transparent border-none outline-none text-[11px] min-w-[100px] px-1 placeholder-gray-400 text-gray-700 dark:text-gray-300"
                    />
                    <button type="button" onClick={(e) => { e.preventDefault(); clearQuickAdd(); }} className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full text-gray-400 hover:text-red-500 transition-colors ml-1"><X size={12} /></button>
                 </div>
                 {quickAddSuggestions.length > 0 && (
                    <div className="absolute top-full left-0 mt-1 w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl z-20 max-h-48 overflow-y-auto">
                       {quickAddSuggestions.map((s, i) => (
                          <div 
                             key={quickAddDocId ? s.toISOString() : s.id} 
                             onClick={() => {
                                if (!quickAddDocId) {
                                   setQuickAddDocId(s.id);
                                } else {
                                   const key = formatDateKey(s);
                                   if (!quickAddDates.includes(key)) setQuickAddDates([...quickAddDates, key]);
                                }
                                setQuickAddInput('');
                                focusQuickAddInput();
                             }}
                             className={cn("px-3 py-2 text-[11px] border-b border-gray-100 dark:border-gray-700 last:border-none cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/20", i === 0 ? "bg-blue-50/50 dark:bg-blue-900/10" : "")}
                          >
                             {quickAddDocId ? (
                                <span className="font-bold">{s.getDate()} {s.toLocaleString('default', { month: 'short' })} <span className="text-gray-400 font-normal ml-1">({s.toLocaleString('default', {weekday: 'short'})})</span></span>
                             ) : (
                                <span className="font-bold">{s.name} <span className="text-gray-400 font-normal ml-1">{s.longName && `(${s.longName})`}</span></span>
                             )}
                          </div>
                       ))}
                    </div>
                 )}
               </form>
               {!quickAddDocId ? (
                 <p className="text-[9px] text-gray-400 mt-1 italic pl-1">Type doctor name, hit Enter.</p>
               ) : (
                 <p className="text-[9px] text-gray-400 mt-1 italic pl-1">Type date number, hit Space or Comma. Hit Enter to save.</p>
               )}
            </div>
              </>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6 px-1 print-hide">
          <div className="bg-white/80 dark:bg-gray-800/80 rounded-2xl p-4 shadow-lg border border-white/20 dark:border-gray-700">
            <div className="flex items-center gap-2 mb-3 pb-2 border-b border-gray-100 dark:border-gray-700"><BarChart3 size={16} className="text-purple-500" /><h3 className="text-xs font-black uppercase text-gray-500 tracking-widest">Total Counts</h3></div>
            <div className="space-y-3">
              {Object.entries(CATEGORIES).map(([catKey, cat]) => (
                <div key={catKey}><div className={cn("text-[9px] font-bold uppercase mb-1", cat.color)}>{cat.label}</div><div className="grid grid-cols-4 gap-2">{doctors.filter(d => d.category === catKey).map(doc => { const { count, suns } = getDocStatsInCycle(doc.id); if (count === 0) return null; return ( <div key={doc.id} className={cn("flex flex-col items-center bg-gray-50 dark:bg-gray-700/50 rounded p-1 border border-gray-100 dark:border-gray-700", doc.archived && "opacity-60 text-gray-400")}><span className={cn("text-[9px] truncate w-full text-center font-bold", doc.archived && "text-gray-400")} style={{ fontFamily: '"PT Sans Narrow"', fontWeight: 700 }}>{doc.name}</span><span className={cn("text-[10px] font-mono", doc.archived ? "text-gray-400" : "text-gray-600 dark:text-gray-300")}>{count} {suns > 0 && <span className="text-red-400 text-[8px]">({suns}S)</span>}</span></div> ); })}</div></div>
              ))}
            </div>
          </div>
          {viewMode === 'calendar' && (
            <div className="bg-white/80 dark:bg-gray-800/80 rounded-2xl p-4 shadow-lg border border-white/20 dark:border-gray-700">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-gray-100 dark:border-gray-700"><PieChart size={16} className="text-pink-500" /><h3 className="text-xs font-black uppercase text-gray-500 tracking-widest">Faculty Log</h3></div>
              <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {doctors.filter(d => d.category === 'faculty').map(doc => {
                   const dates = cycle.dates.filter(d => (assignments[formatDateKey(d)] || []).includes(doc.id)).map(d => d.getDate());
                   if(dates.length === 0) return null;
                   const dateString = dates.join(', ');
                   return (
                     <div key={doc.id} className={cn("flex items-center justify-between bg-gray-50 dark:bg-gray-700/50 p-1.5 rounded-lg text-xs border border-gray-100 dark:border-gray-700", doc.archived && "opacity-60")}>
                        <div className="flex items-center gap-2 overflow-hidden w-full pr-2">
                           <span className={cn("font-bold truncate w-24 flex-shrink-0", doc.archived ? "text-gray-400" : "text-gray-700 dark:text-gray-300")} style={{ fontFamily: '"PT Sans Narrow"', fontWeight: 700 }}>{doc.name}</span>
                           <span className="text-[10px] font-mono text-gray-500 truncate">{dateString}</span>
                        </div>
                        <button onClick={() => navigator.clipboard.writeText(`${doc.name}: ${dateString}`)} className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-md text-gray-400 hover:text-blue-500 transition-colors flex-shrink-0"><Copy size={14} /></button>
                     </div>
                   )
                })}
              </div>
            </div>
          )}
        </div>

        {lastUpdated && (
           <div className="text-center mt-8 text-[9px] font-mono uppercase tracking-widest text-gray-400 print-hide">
              Last Updated: {new Date(lastUpdated).toLocaleString()}
           </div>
        )}
      </main>

      {/* MODALS */}
      
      {/* Login Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowLoginModal(false)}>
          <div onClick={(e) => e.stopPropagation()} className="bg-white dark:bg-gray-900 w-full max-w-sm rounded-2xl shadow-2xl p-6 border border-gray-100 dark:border-gray-800 relative">
            <button onClick={() => setShowLoginModal(false)} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"><X size={20} /></button>
            <h3 className="text-lg font-bold mb-4 text-gray-800 dark:text-gray-100">Admin Login</h3>
            <form onSubmit={handleLogin} className="space-y-4">
              <div><label className="block text-xs font-bold text-gray-500 mb-1">Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none text-gray-800 dark:text-gray-200"/></div>
              <div><label className="block text-xs font-bold text-gray-500 mb-1">Password</label><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none text-gray-800 dark:text-gray-200"/></div>
              {authError && <p className="text-xs text-red-500 font-bold">{authError}</p>}<button type="submit" className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition-colors">Sign In</button>
            </form>
          </div>
        </div>
      )}

      {/* Staff Manager */}
      {showDocManager && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowDocManager(false)}>
          <div onClick={(e) => e.stopPropagation()} className="bg-white dark:bg-gray-900 w-full max-w-sm rounded-2xl shadow-2xl flex flex-col max-h-[85vh] border border-gray-100 dark:border-gray-800 relative">
            {pickingColorFor && (
               <div className="absolute inset-0 z-[70] bg-white/95 dark:bg-gray-900/95 rounded-2xl flex flex-col items-center justify-center p-6"><h3 className="text-sm font-bold uppercase mb-4 text-gray-500">Select Color</h3><div className="grid grid-cols-5 gap-3">{PASTEL_COLORS.map(c => ( <button key={c} style={{backgroundColor: c}} className="w-10 h-10 rounded-full border-2 border-transparent hover:scale-110 shadow-sm transition-all" onClick={() => { setDoctors(doctors.map(d => d.id === pickingColorFor ? {...d, color: c} : d)); setPickingColorFor(null); }} /> ))}</div><button onClick={() => setPickingColorFor(null)} className="mt-6 text-xs font-bold text-gray-400 underline">Cancel</button></div>
            )}
            <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center bg-gray-50/50 dark:bg-gray-800/50 rounded-t-2xl"><h3 className="font-bold text-sm uppercase text-gray-600 dark:text-gray-300">Staff List</h3><button onClick={() => setShowDocManager(false)} className="p-1 hover:bg-gray-200 rounded-full"><X size={18}/></button></div>
            <div className="p-4 overflow-y-auto space-y-6 custom-scrollbar">
              {Object.keys(CATEGORIES).map(catKey => (
                <div key={catKey} className="space-y-2"><div className="flex justify-between items-end border-b border-gray-100 dark:border-gray-800 pb-1"><span className={cn("text-[10px] font-black uppercase tracking-widest", CATEGORIES[catKey].color)}>{CATEGORIES[catKey].label}</span><button onClick={() => setDoctors([...doctors, { id: Date.now().toString(), name: "Dr. Name", category: catKey, color: PASTEL_COLORS[doctors.length % PASTEL_COLORS.length] }])} className="text-blue-500 text-[10px] font-bold bg-blue-50 px-2 py-0.5 rounded">+ ADD</button></div>
                  <div className="grid grid-cols-2 gap-2">
                    {doctors.filter(d => d.category === catKey && !d.archived).map(doc => (
                      <div key={doc.id} className="relative flex items-start bg-gray-50 dark:bg-gray-800/50 rounded-lg border border-gray-100 dark:border-gray-700 overflow-hidden pr-10 py-1">
                        <button onClick={() => setPickingColorFor(doc.id)} className="ml-1.5 mt-1.5 w-5 h-5 rounded-full shadow-sm border border-black/10 flex-shrink-0" style={{ backgroundColor: doc.color }}></button>
                        <div className="flex flex-col w-full ml-1 border-l border-gray-200 dark:border-gray-700 pl-1 my-1">
                          <input className="w-full bg-transparent text-[11px] px-2 py-0.5 outline-none font-bold" placeholder="Short Name" style={{ fontFamily: '"PT Sans Narrow"', fontWeight: 700 }} value={doc.name} onChange={(e) => setDoctors(doctors.map(d => d.id === doc.id ? {...d, name: e.target.value} : d))} />
                          <input className="w-full bg-transparent text-[9px] px-2 py-0.5 outline-none text-gray-500" placeholder="Long Name (Optional)" value={doc.longName || ''} onChange={(e) => setDoctors(doctors.map(d => d.id === doc.id ? {...d, longName: e.target.value} : d))} />
                        </div>
                        <div className="absolute right-1.5 top-2 flex flex-col gap-1.5 items-center">
                          <button onClick={() => handleToggleArchiveDoctor(doc.id)} title="Archive" aria-label={`Archive ${doc.name}`} className="text-gray-400 hover:text-amber-500"><Archive size={12}/></button>
                          <button onClick={() => handleDeleteDoctor(doc.id)} title="Delete" aria-label={`Delete ${doc.name}`} className="text-red-400 hover:text-red-600"><Trash2 size={12}/></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {doctors.some(d => d.archived) && (
                <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => setShowArchivedStaff(prev => !prev)}
                    className="w-full flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 pb-1"
                  >
                    <span className="flex items-center gap-1">
                      {showArchivedStaff ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      Archived ({doctors.filter(d => d.archived).length})
                    </span>
                  </button>
                  {showArchivedStaff && (
                    <div className="grid grid-cols-2 gap-2">
                      {doctors.filter(d => d.archived).map(doc => (
                        <div key={doc.id} className="relative flex items-start bg-gray-100 dark:bg-gray-800/80 rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden pr-10 py-1 opacity-75">
                          <button onClick={() => setPickingColorFor(doc.id)} className="ml-1.5 mt-1.5 w-5 h-5 rounded-full shadow-sm border border-black/10 flex-shrink-0 bg-gray-300 dark:bg-gray-600"></button>
                          <div className="flex flex-col w-full ml-1 border-l border-gray-200 dark:border-gray-700 pl-1 my-1">
                            <input className="w-full bg-transparent text-[11px] px-2 py-0.5 outline-none font-bold text-gray-500 dark:text-gray-400" placeholder="Short Name" style={{ fontFamily: '"PT Sans Narrow"', fontWeight: 700 }} value={doc.name} onChange={(e) => setDoctors(doctors.map(d => d.id === doc.id ? {...d, name: e.target.value} : d))} />
                            <span className="text-[8px] uppercase tracking-wider text-gray-400 px-2">{CATEGORIES[doc.category]?.label}</span>
                          </div>
                          <div className="absolute right-1.5 top-2 flex flex-col gap-1.5 items-center">
                            <button onClick={() => handleToggleArchiveDoctor(doc.id)} title="Restore" aria-label={`Restore ${doc.name}`} className="text-gray-400 hover:text-emerald-500"><ArchiveRestore size={12}/></button>
                            <button onClick={() => handleDeleteDoctor(doc.id)} title="Delete" aria-label={`Delete ${doc.name}`} className="text-red-400 hover:text-red-600"><Trash2 size={12}/></button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="p-4 border-t border-gray-100 dark:border-gray-800"><button onClick={() => { saveToCloud({ doctors, assignments }); setShowDocManager(false); }} className="w-full bg-blue-600 text-white py-2.5 rounded-xl font-bold text-xs uppercase">Save Changes</button></div>
          </div>
        </div>
      )}

      {/* Date Editor */}
      {editingDay && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => {saveToCloud(); setEditingDay(null);}}>
          <div onClick={(e) => e.stopPropagation()} className="bg-white dark:bg-gray-900 w-full max-w-md rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 flex flex-col max-h-[85vh] max-h-[85dvh]">
             <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center bg-gray-50/50 dark:bg-gray-800/50 rounded-t-2xl flex-shrink-0"><div><h4 className="font-bold text-lg">{editingDay.dateObj.getDate()} {editingDay.dateObj.toLocaleString('default',{month:'short'})}</h4><p className="text-xs text-gray-400 font-bold uppercase">{editingDay.dateObj.toLocaleString('default',{weekday:'long'})}</p></div><button onClick={() => {saveToCloud(); setEditingDay(null);}} className="bg-gray-100 dark:bg-gray-700 p-1 rounded-full"><Check size={18} className="text-green-600"/></button></div>
             <div className="p-4 overflow-y-auto min-h-0 flex-1 space-y-4">
                <input className="w-full p-2 bg-gray-50 dark:bg-black border border-gray-200 dark:border-gray-700 rounded-lg text-sm outline-none" placeholder={(editingDay.dateObj.getDay() === 0 ? getDayUnit(editingDay.dateObj) : "") || "Add a note..."} value={notes[editingDay.dateKey] || ''} onChange={(e) => setNotes({...notes, [editingDay.dateKey]: e.target.value})} />
                <div className="grid grid-cols-2 gap-3">
                  {Object.entries(CATEGORIES).map(([catKey, cat]) => (
                    <div key={catKey} className="space-y-1"><div className={cn("text-[10px] font-black uppercase mb-1", cat.color)}>{cat.label}</div><div className="flex flex-col gap-1">{doctors.filter(d => d.category === catKey && !d.archived).map(doc => { const isSelected = (assignments[editingDay.dateKey] || []).includes(doc.id); return ( <button key={doc.id} onClick={() => toggleDocAssignment(doc.id)} className={cn("w-full flex items-center justify-between p-1.5 rounded-lg border transition-all", isSelected ? "bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800" : "bg-white dark:bg-gray-800 border-transparent")}><div className="flex items-center gap-1.5 overflow-hidden"><div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{backgroundColor: doc.color}}/><span className="text-[11px] font-bold text-gray-700 dark:text-gray-300 truncate" style={{ fontFamily: '"PT Sans Narrow"', fontWeight: 700 }}>{doc.name}</span></div>{isSelected && <Check size={12} className="text-blue-600"/>}</button> )})}</div></div>
                  ))}
                </div>
                {doctors.some(d => d.archived) && (
                  <div className="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setShowArchivedInEditor(prev => !prev)}
                      className="flex items-center gap-1 text-[10px] font-black uppercase text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                    >
                      {showArchivedInEditor ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      Archived ({doctors.filter(d => d.archived).length})
                    </button>
                    {showArchivedInEditor && (
                      <div className="grid grid-cols-2 gap-1">
                        {doctors.filter(d => d.archived).map(doc => {
                          const isSelected = (assignments[editingDay.dateKey] || []).includes(doc.id);
                          return (
                            <button key={doc.id} onClick={() => toggleDocAssignment(doc.id)} className={cn("w-full flex items-center justify-between p-1.5 rounded-lg border transition-all", isSelected ? "bg-gray-200 dark:bg-gray-700 border-gray-300 dark:border-gray-600" : "bg-gray-50 dark:bg-gray-800/50 border-transparent opacity-70")}>
                              <div className="flex items-center gap-1.5 overflow-hidden">
                                <div className="w-2.5 h-2.5 rounded-full flex-shrink-0 bg-gray-300 dark:bg-gray-600" />
                                <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 truncate" style={{ fontFamily: '"PT Sans Narrow"', fontWeight: 700 }}>{doc.name}</span>
                              </div>
                              {isSelected && <Check size={12} className="text-gray-500" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
             </div>
             <div className="p-3 border-t border-gray-100 dark:border-gray-800 flex-shrink-0"><button onClick={() => { saveToCloud(); setEditingDay(null); }} className="w-full bg-black dark:bg-white text-white dark:text-black py-2 rounded-lg font-bold text-xs uppercase">Done</button></div>
          </div>
        </div>
      )}

      {/* Changelog Modal */}
      {showChangelog && (() => {
        const cycleKeys = new Set(cycle.dates.map(d => formatDateKey(d)));
        const filtered = changelogEntries.filter(entry => {
          if (changelogFilter === 'cycle' && !cycleKeys.has(entry.dateKey)) return false;
          if (changelogDoctor !== 'all') {
            const involved = [...(entry.fromDocIds || []), ...(entry.toDocIds || [])];
            if (!involved.includes(changelogDoctor)) return false;
          }
          return true;
        });

        const badgeStyles = {
          replace: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
          add: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
          remove: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300',
          note: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
        };
        const badgeLabels = {
          replace: 'Exchange',
          add: 'Added',
          remove: 'Removed',
          note: 'Note',
        };

        const formatRosterDate = (dateKey) => {
          if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '';
          const [y, m, d] = dateKey.split('-').map(Number);
          return createKolkataDate(y, m - 1, d).toLocaleDateString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: 'numeric',
            month: 'short',
          });
        };

        const formatDayGroup = (iso) => {
          const dt = new Date(iso);
          const today = formatDateKey(new Date());
          const yestDate = new Date();
          yestDate.setDate(yestDate.getDate() - 1);
          const key = formatDateKey(dt);
          if (key === today) return 'Today';
          if (key === formatDateKey(yestDate)) return 'Yesterday';
          return dt.toLocaleDateString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          });
        };

        const groups = [];
        for (const entry of filtered) {
          const label = formatDayGroup(entry.timestamp);
          const last = groups[groups.length - 1];
          if (last && last.label === label) last.items.push(entry);
          else groups.push({ label, items: [entry] });
        }

        return (
          <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => { setShowChangelog(false); setEditingReasonId(null); }}>
            <div onClick={(e) => e.stopPropagation()} className="bg-white dark:bg-gray-900 w-full max-w-md rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 flex flex-col max-h-[85vh] max-h-[85dvh]">
              <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center bg-gray-50/50 dark:bg-gray-800/50 rounded-t-2xl flex-shrink-0">
                <div className="flex items-center gap-2">
                  <History size={18} className="text-indigo-500" />
                  <h3 className="font-bold text-sm uppercase tracking-wider text-gray-700 dark:text-gray-200">Change Log</h3>
                </div>
                <button onClick={() => { setShowChangelog(false); setEditingReasonId(null); }} className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full">
                  <X size={18} />
                </button>
              </div>

              <div className="px-4 py-2.5 border-b border-gray-100 dark:border-gray-800 flex items-center gap-2 flex-shrink-0">
                <div className="flex bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5 text-[10px] font-bold">
                  <button
                    onClick={() => setChangelogFilter('cycle')}
                    className={cn("px-2.5 py-1 rounded-md transition-colors", changelogFilter === 'cycle' ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500")}
                  >
                    This Cycle
                  </button>
                  <button
                    onClick={() => setChangelogFilter('all')}
                    className={cn("px-2.5 py-1 rounded-md transition-colors", changelogFilter === 'all' ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500")}
                  >
                    All
                  </button>
                </div>
                <select
                  value={changelogDoctor}
                  onChange={(e) => setChangelogDoctor(e.target.value)}
                  className="flex-1 min-w-0 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg px-2 py-1 text-[11px] font-medium text-gray-700 dark:text-gray-200 outline-none"
                >
                  <option value="all">All doctors</option>
                  {doctors.map(d => (
                    <option key={d.id} value={d.id}>{d.name}{d.archived ? ' (Archived)' : ''}</option>
                  ))}
                </select>
              </div>

              <div className="p-4 overflow-y-auto min-h-0 flex-1 space-y-4 custom-scrollbar">
                {changelogLoading ? (
                  <p className="text-center text-xs text-gray-400 py-8">Loading change log...</p>
                ) : groups.length === 0 ? (
                  <p className="text-center text-xs text-gray-400 py-8">No changes recorded yet.</p>
                ) : (
                  groups.map(group => (
                    <div key={group.label} className="space-y-2">
                      <div className="text-[10px] font-black uppercase tracking-widest text-gray-400">{group.label}</div>
                      <div className="space-y-2">
                        {group.items.map(entry => {
                          const timeStr = new Date(entry.timestamp).toLocaleTimeString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            hour: '2-digit',
                            minute: '2-digit',
                          });
                          const author = entry.by === 'cli-import'
                            ? 'CLI import'
                            : (entry.by ? entry.by.split('@')[0] : '');
                          const isEditingThis = editingReasonId === entry.id;
                          return (
                            <div key={entry.id} className="bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-700/70 rounded-xl p-2.5 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className={cn("text-[9px] font-bold uppercase px-1.5 py-0.5 rounded", badgeStyles[entry.type] || badgeStyles.note)}>
                                    {badgeLabels[entry.type] || entry.type}
                                  </span>
                                  <span className="text-[11px] font-bold text-gray-800 dark:text-gray-200">{formatRosterDate(entry.dateKey)}</span>
                                </div>
                                <span className="text-[9px] text-gray-400 font-mono">{timeStr}{author ? ` · ${author}` : ''}</span>
                              </div>
                              <p className="text-xs text-gray-700 dark:text-gray-300 leading-snug">
                                {entry.type === 'replace'
                                  ? (entry.summary || '')
                                      .replace(/^Replaced (.+) with (.+)$/, '$1 → $2')
                                      .replace(/ -> /g, ' → ')
                                  : entry.summary}
                              </p>
                              {isEditingThis ? (
                                <div className="flex items-center gap-1.5 pt-1">
                                  <input
                                    type="text"
                                    value={reasonDraft}
                                    onChange={(e) => setReasonDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSaveReason(entry.id);
                                      if (e.key === 'Escape') { setEditingReasonId(null); setReasonDraft(''); }
                                    }}
                                    placeholder="e.g. Swap with 2 Jan"
                                    autoFocus
                                    className="flex-1 px-2 py-1 text-[11px] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-md outline-none"
                                  />
                                  <button onClick={() => handleSaveReason(entry.id)} className="px-2 py-1 bg-indigo-600 text-white text-[10px] font-bold rounded-md">Save</button>
                                  <button onClick={() => { setEditingReasonId(null); setReasonDraft(''); }} className="p-1 text-gray-400 hover:text-gray-600"><X size={13} /></button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  {entry.reason ? (
                                    <p className="text-[10px] italic text-gray-500 dark:text-gray-400">"{entry.reason}"</p>
                                  ) : (
                                    <span />
                                  )}
                                  {!isLocked && (
                                    <button
                                      onClick={() => { setEditingReasonId(entry.id); setReasonDraft(entry.reason || ''); }}
                                      className="text-[9px] font-bold text-indigo-500 hover:text-indigo-600 whitespace-nowrap"
                                    >
                                      {entry.reason ? 'Edit reason' : '+ Reason'}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 pointer-events-none">
          <div className={cn(
            "pointer-events-auto relative backdrop-blur-md px-6 py-4 rounded-2xl shadow-2xl border min-w-[260px] max-w-sm w-full",
            toast.error ? "bg-red-950/95 text-red-100 border-red-700" : "bg-gray-900/95 text-white border-gray-700/80"
          )}>
            <button
              onClick={() => {
                if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
                setToast(null);
              }}
              aria-label="Close notification"
              className="absolute top-2.5 right-2.5 p-1 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X size={16} />
            </button>
            {toast.error ? (
              <div className="flex items-center gap-3 pr-6 text-sm font-bold">
                <span className="bg-red-500/20 text-red-400 p-1.5 rounded-full flex-shrink-0"><X size={18} strokeWidth={3} /></span>
                <span>{toast.message}</span>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center gap-1.5 pt-0.5">
                <div className="flex items-center gap-2 pr-4">
                  <span className="bg-emerald-500/20 text-emerald-400 p-1 rounded-full"><Check size={16} strokeWidth={3} /></span>
                  <span className="text-base font-bold">{toast.docName} <span className="text-gray-400 font-normal text-sm">assigned</span></span>
                </div>
                <div className="flex items-baseline justify-center gap-2 mt-1">
                  <span className="text-xs uppercase tracking-wider text-gray-400 font-bold">Total</span>
                  <span className="text-3xl font-black text-amber-400 leading-none">{toast.count}</span>
                  {toast.suns > 0 && (
                    <span className="text-sm font-bold text-rose-400 bg-rose-500/15 px-2 py-0.5 rounded-full">
                      {toast.suns} Sun
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer Nav */}
      <nav className="fixed bottom-0 w-full bg-white/90 dark:bg-gray-900/90 backdrop-blur-lg border-t border-gray-200 dark:border-gray-800 p-3 z-50 flex justify-around items-center print-hide">
        <button onClick={() => setViewMode(viewMode === 'calendar' ? 'table' : 'calendar')} className="flex flex-col items-center gap-1 text-gray-400 hover:text-purple-600">
           <div className="p-1.5 rounded-full hover:bg-purple-50 transition-colors">
              {viewMode === 'calendar' ? <Table size={20} /> : <Calendar size={20} />}
           </div>
           <span className="text-[9px] font-bold">View</span>
        </button>
        {!isLocked && (
          <button onClick={() => setShowDocManager(true)} className="flex flex-col items-center gap-1 text-gray-400 hover:text-blue-600">
             <div className="p-1.5 rounded-full hover:bg-blue-50 transition-colors"><UserPlus size={20} /></div>
             <span className="text-[9px] font-bold">Staff</span>
          </button>
        )}
        <button onClick={() => setShowChangelog(true)} className="flex flex-col items-center gap-1 text-gray-400 hover:text-indigo-600">
           <div className="p-1.5 rounded-full hover:bg-indigo-50 transition-colors"><History size={20} /></div>
           <span className="text-[9px] font-bold">Log</span>
        </button>
        <button onClick={() => window.print()} className="flex flex-col items-center gap-1 text-gray-400 hover:text-amber-600">
           <div className="p-1.5 rounded-full hover:bg-amber-50 transition-colors"><Printer size={20} /></div>
           <span className="text-[9px] font-bold">Print</span>
        </button>
        <button onClick={exportCSV} className="flex flex-col items-center gap-1 text-gray-400 hover:text-green-600">
           <div className="p-1.5 rounded-full hover:bg-green-50 transition-colors"><FileText size={20} /></div>
           <span className="text-[9px] font-bold">CSV</span>
        </button>
      </nav>
    </div>
  );
}
