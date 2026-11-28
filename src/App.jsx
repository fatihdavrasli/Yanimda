import React, { useState, useEffect, useRef, useMemo } from "react";
import { initializeApp, getApps } from "firebase/app";
import {
  getDatabase,
  ref,
  set,
  push,
  onValue,
  onDisconnect,
  remove,
} from "firebase/database";
import {
  HeartHandshake,
  MapPin,
  Heart,
  X,
  MessageCircle,
  Send,
  LogOut,
  Shield,
  Lock,
  Ban,
  Flag,
  ChevronRight,
  Sparkles,
  Bell,
  UserMinus,
  Sun,
  Moon,
  Share2,
  Check,
  Filter,
  Clock,
} from "lucide-react";

const FIREBASE_CONFIG =
  typeof window !== "undefined" && window.__FIREBASE_CONFIG__
    ? window.__FIREBASE_CONFIG__
    : null;

const STORAGE_PREFIX = "yanimda_helal_";
const DB_ROOT = "yanimda";
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const AGE_RANGES = ["18–22", "23–27", "28–34", "35–44", "45+"];
const GENDERS = ["Kadın", "Erkek"];
const INTENT_OPTIONS = [
  "Ciddi tanışma",
  "Sohbet & dostluk",
  "Aynı şehirde çay/kahve",
  "Evlilik odaklı",
];
const INTEREST_OPTIONS = [
  "Kitap",
  "Yürüyüş",
  "Kahve",
  "Seyahat",
  "Teknoloji",
  "Gönüllülük",
  "Sinema",
  "Sakin sohbet",
];
const ICEBREAKERS = [
  "Sence sakin bir akşamı en güzel yapan şey ne?",
  "Şehrinde en sevdiğin sessiz ve huzurlu köşe neresi?",
  "Şu aralar seni en çok düşündüren veya heyecanlandıran konu ne?",
  "Fotoğrafsız tanışmanın en güzel yanı sence hangisi?",
];

function buildDmThreadKey(uidA, uidB) {
  return [String(uidA || ""), String(uidB || "")].sort().join("__");
}

function isReservedFdName(rawName) {
  return String(rawName || "").trim().toLocaleUpperCase("tr") === "FD";
}

function hashSecret(secret) {
  const input = `yanimda_fd_salt::${String(secret || "")}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function formatRelativeLoginTime(ts) {
  if (!ts) return "Az önce";
  const diffMs = Math.max(0, Date.now() - Number(ts));
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Az önce";
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa önce`;
  return "24 sa içinde";
}

export default function App() {
  const [nickname, setNickname] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(`${STORAGE_PREFIX}nickname`) || "";
  });

  const [city, setCity] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(`${STORAGE_PREFIX}city`) || "";
  });

  const [gender, setGender] = useState(() => {
    if (typeof window === "undefined") return "Kadın";
    return window.localStorage.getItem(`${STORAGE_PREFIX}gender`) || "Kadın";
  });

  const [ageRange, setAgeRange] = useState(() => {
    if (typeof window === "undefined") return "23–27";
    return window.localStorage.getItem(`${STORAGE_PREFIX}age_range`) || "23–27";
  });

  const [intent, setIntent] = useState(() => {
    if (typeof window === "undefined") return "Sohbet & dostluk";
    return window.localStorage.getItem(`${STORAGE_PREFIX}intent`) || "Sohbet & dostluk";
  });

  const [intentNote, setIntentNote] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(`${STORAGE_PREFIX}intent_note`) || "";
  });

  const [interests, setInterests] = useState(() => {
    if (typeof window === "undefined") return ["Sakin sohbet", "Kahve"];
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}interests`);
      return raw ? JSON.parse(raw) : ["Sakin sohbet", "Kahve"];
    } catch {
      return ["Sakin sohbet", "Kahve"];
    }
  });

  const [darkTheme, setDarkTheme] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(`${STORAGE_PREFIX}dark_theme`) === "1";
  });

  const [copiedInvite, setCopiedInvite] = useState(false);

  const [filterSameCity, setFilterSameCity] = useState(false);
  const [filterGender, setFilterGender] = useState("Tümü");
  const [filterAgeRange, setFilterAgeRange] = useState("Tümü");

  const [fdPasswordInput, setFdPasswordInput] = useState("");
  const [fdPasswordConfirm, setFdPasswordConfirm] = useState("");
  const [storedFdAuth, setStoredFdAuth] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}fd_auth`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [isFdAuthenticated, setIsFdAuthenticated] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(`${STORAGE_PREFIX}fd_authed`) === "1";
  });

  const [entered, setEntered] = useState(() => {
    if (typeof window === "undefined") return false;
    const savedNick = window.localStorage.getItem(`${STORAGE_PREFIX}nickname`) || "";
    const savedCity = window.localStorage.getItem(`${STORAGE_PREFIX}city`) || "";
    const wasIn = window.localStorage.getItem(`${STORAGE_PREFIX}entered`) === "1";
    if (!wasIn || !savedNick.trim() || !savedCity.trim()) return false;
    if (isReservedFdName(savedNick) && window.localStorage.getItem(`${STORAGE_PREFIX}fd_authed`) !== "1") {
      return false;
    }
    return true;
  });

  const [myId] = useState(() => {
    if (typeof window === "undefined") return "hd_guest";
    const existing = window.localStorage.getItem(`${STORAGE_PREFIX}uid`);
    if (existing) return existing;
    const created = "hd_" + Math.random().toString(36).slice(2, 9);
    window.localStorage.setItem(`${STORAGE_PREFIX}uid`, created);
    return created;
  });

  const [loginError, setLoginError] = useState("");
  const [statusNotice, setStatusNotice] = useState("");
  const [likeAlert, setLikeAlert] = useState(null);
  const [messageAlert, setMessageAlert] = useState(null);
  const [unreadByPeer, setUnreadByPeer] = useState({});
  const [activeTab, setActiveTab] = useState("discover");

  const [onlineUsers, setOnlineUsers] = useState([]);
  const [recentLoginsMap, setRecentLoginsMap] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}login_history`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [skippedIds, setSkippedIds] = useState([]);
  const [likedIds, setLikedIds] = useState(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}liked_ids`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [incomingLikes, setIncomingLikes] = useState({});
  const [matchedUser, setMatchedUser] = useState(null);
  const [unmatchConfirmUser, setUnmatchConfirmUser] = useState(null);

  const [bannedUsers, setBannedUsers] = useState(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}banned_users`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [reportsList, setReportsList] = useState(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}reports`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [reportTargetUser, setReportTargetUser] = useState(null);
  const [reportReason, setReportReason] = useState("");

  const [dmPeer, setDmPeer] = useState(null);
  const [dmMessages, setDmMessages] = useState([]);
  const [dmInput, setDmInput] = useState("");

  const dbRef = useRef(null);
  const dmBottomRef = useRef(null);
  const seenDmIdsRef = useRef(new Set());
  const initialThreadLoadedRef = useRef(new Set());
  const seenUnmatchIdsRef = useRef(new Set());
  const initialUnmatchLoadedRef = useRef(false);
  const seenIncomingLikeKeysRef = useRef(new Set());
  const initialLikesLoadedRef = useRef(false);

  const typingFdName = isReservedFdName(nickname);
  const isFdAdmin = entered && isReservedFdName(nickname) && isFdAuthenticated;
  const isMyBanned = Boolean(bannedUsers && bannedUsers[myId]);

  const ui = useMemo(() => {
    if (darkTheme) {
      return {
        page: "bg-[#111513] text-[#eef2ef]",
        card: "bg-[#181e1b] border-[#29332d] text-[#eef2ef]",
        soft: "bg-[#1e2622] border-[#2d3832] text-[#cfd8d2]",
        input: "bg-[#121714] border-[#2e3a33] text-[#f2f5f3] placeholder-[#78877e]",
        muted: "text-[#8e9e95]",
        title: "text-[#f5f8f6]",
        tabActive: "bg-[#eef2ef] text-[#111513] border-[#eef2ef]",
        tabIdle: "bg-[#181e1b] text-[#eef2ef] border-[#29332d]",
        divider: "border-[#26302b]",
      };
    }
    return {
      page: "bg-[#f5f5f0] text-[#1c2420]",
      card: "bg-white border-[#e2e4dc] text-[#1c2420]",
      soft: "bg-[#f8f8f4] border-[#e4e6de] text-[#3a4940]",
      input: "bg-[#f8f8f4] border-[#dce0d8] text-[#18201c] placeholder-[#828f87]",
      muted: "text-[#6d7a72]",
      title: "text-[#18201c]",
      tabActive: "bg-[#18201c] text-white border-[#18201c]",
      tabIdle: "bg-white text-[#1c2420] border-[#e2e4dc]",
      divider: "border-[#eceee7]",
    };
  }, [darkTheme]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${STORAGE_PREFIX}nickname`, nickname);
    window.localStorage.setItem(`${STORAGE_PREFIX}city`, city);
    window.localStorage.setItem(`${STORAGE_PREFIX}gender`, gender);
    window.localStorage.setItem(`${STORAGE_PREFIX}age_range`, ageRange);
    window.localStorage.setItem(`${STORAGE_PREFIX}intent`, intent);
    window.localStorage.setItem(`${STORAGE_PREFIX}intent_note`, intentNote);
    window.localStorage.setItem(`${STORAGE_PREFIX}interests`, JSON.stringify(interests));
    window.localStorage.setItem(`${STORAGE_PREFIX}dark_theme`, darkTheme ? "1" : "0");
    window.localStorage.setItem(`${STORAGE_PREFIX}entered`, entered ? "1" : "0");
    window.localStorage.setItem(`${STORAGE_PREFIX}fd_authed`, isFdAuthenticated ? "1" : "0");
  }, [
    nickname,
    city,
    gender,
    ageRange,
    intent,
    intentNote,
    interests,
    darkTheme,
    entered,
    isFdAuthenticated,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${STORAGE_PREFIX}liked_ids`, JSON.stringify(likedIds));
  }, [likedIds]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${STORAGE_PREFIX}banned_users`, JSON.stringify(bannedUsers));
  }, [bannedUsers]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${STORAGE_PREFIX}reports`, JSON.stringify(reportsList.slice(-80)));
  }, [reportsList]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${STORAGE_PREFIX}login_history`, JSON.stringify(recentLoginsMap));
  }, [recentLoginsMap]);

  useEffect(() => {
    if (!FIREBASE_CONFIG || !FIREBASE_CONFIG.databaseURL) return;
    try {
      const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
      dbRef.current = getDatabase(app);
    } catch (err) {
      console.error("Helal Date Firebase başlatılamadı:", err);
    }
  }, []);

  useEffect(() => {
    if (!dbRef.current) return;

    const unsubFdAuth = onValue(ref(dbRef.current, `${DB_ROOT}/admin_config/fd`), (snap) => {
      const val = snap.val();
      if (val && val.passwordHash) {
        setStoredFdAuth(val);
        if (typeof window !== "undefined") {
          window.localStorage.setItem(`${STORAGE_PREFIX}fd_auth`, JSON.stringify(val));
        }
      }
    });

    const unsubBans = onValue(ref(dbRef.current, `${DB_ROOT}/banned_users`), (snap) => {
      const val = snap.val() || {};
      setBannedUsers(val);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(`${STORAGE_PREFIX}banned_users`, JSON.stringify(val));
      }
    });

    const unsubReports = onValue(ref(dbRef.current, `${DB_ROOT}/reports`), (snap) => {
      const val = snap.val() || {};
      const arr = Object.entries(val)
        .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
        .sort((a, b) => (b.ts || 0) - (a.ts || 0))
        .slice(0, 80);
      setReportsList(arr);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(`${STORAGE_PREFIX}reports`, JSON.stringify(arr));
      }
    });

    const unsubLogins = onValue(ref(dbRef.current, `${DB_ROOT}/login_history`), (snap) => {
      const val = snap.val() || {};
      setRecentLoginsMap((prev) => ({ ...prev, ...val }));
    });

    return () => {
      unsubFdAuth();
      unsubBans();
      unsubReports();
      unsubLogins();
    };
  }, []);

  useEffect(() => {
    if (!isMyBanned || isFdAdmin) return;
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/users/${myId}`));
    }
    setDmPeer(null);
    setEntered(false);
    setLoginError("Yönetici (FD) tarafından sistemden uzaklaştırıldınız.");
  }, [isMyBanned, isFdAdmin, myId]);

  useEffect(() => {
    if (!entered) return;
    const cleanNick = isReservedFdName(nickname) ? "FD" : nickname.trim();
    const cleanCity = city.trim();
    if (!cleanNick || !cleanCity) return;

    const loginTs = Date.now();
    const loginEntry = {
      id: myId,
      name: cleanNick,
      city: cleanCity,
      gender,
      ageRange,
      intent,
      isAdmin: isFdAdmin,
      lastLoginAt: loginTs,
    };

    setRecentLoginsMap((prev) => ({
      ...prev,
      [myId]: {
        ...(prev[myId] || {}),
        ...loginEntry,
        lastLoginAt: loginTs,
      },
    }));

    if (dbRef.current) {
      const userRef = ref(dbRef.current, `${DB_ROOT}/users/${myId}`);
      set(userRef, {
        id: myId,
        name: cleanNick,
        city: cleanCity,
        gender,
        ageRange,
        intent,
        intentNote: intentNote.trim().slice(0, 90),
        interests,
        isAdmin: isFdAdmin,
        updatedAt: loginTs,
      });
      onDisconnect(userRef).remove();

      set(ref(dbRef.current, `${DB_ROOT}/login_history/${myId}`), loginEntry);

      const unsubUsers = onValue(ref(dbRef.current, `${DB_ROOT}/users`), (snap) => {
        const val = snap.val() || {};
        setOnlineUsers(Object.values(val).filter((u) => u && u.id));
      });

      const unsubMyLikes = onValue(ref(dbRef.current, `${DB_ROOT}/likes/${myId}`), (snap) => {
        const val = snap.val() || {};
        setIncomingLikes(val);

        const entries = Object.entries(val).map(([likerId, item]) => ({
          likerId,
          fromId: item?.fromId || likerId,
          fromName: item?.fromName || "Bir kullanıcı",
          ts: item?.ts || 0,
        }));

        if (!initialLikesLoadedRef.current) {
          initialLikesLoadedRef.current = true;
          entries.forEach((entry) => {
            seenIncomingLikeKeysRef.current.add(`${entry.likerId}_${entry.ts}`);
          });
          return;
        }

        entries.forEach((entry) => {
          const eventKey = `${entry.likerId}_${entry.ts}`;
          if (seenIncomingLikeKeysRef.current.has(eventKey)) return;
          seenIncomingLikeKeysRef.current.add(eventKey);

          setLikeAlert({
            fromId: entry.fromId,
            fromName: entry.fromName,
          });
        });
      });

      return () => {
        unsubUsers();
        unsubMyLikes();
      };
    }
  }, [entered, nickname, city, gender, ageRange, intent, intentNote, interests, isFdAdmin, myId]);

  useEffect(() => {
    if (!entered || !dbRef.current) return;
    const unmatchRef = ref(dbRef.current, `${DB_ROOT}/unmatch_notices/${myId}`);

    return onValue(unmatchRef, (snap) => {
      const val = snap.val() || {};
      const entries = Object.entries(val).map(([fbKey, item]) => ({
        fbKey,
        ...item,
      }));

      if (!initialUnmatchLoadedRef.current) {
        initialUnmatchLoadedRef.current = true;
        entries.forEach((n) => {
          if (n.fbKey) seenUnmatchIdsRef.current.add(n.fbKey);
        });
        return;
      }

      entries.forEach((n) => {
        if (!n.fbKey || seenUnmatchIdsRef.current.has(n.fbKey)) return;
        seenUnmatchIdsRef.current.add(n.fbKey);

        const fromId = n.fromId;
        const fromName = n.fromName || "Kullanıcı";

        if (fromId) {
          setLikedIds((prev) => prev.filter((id) => id !== fromId));
          setUnreadByPeer((prev) => {
            const next = { ...prev };
            delete next[fromId];
            return next;
          });
          setDmPeer((curr) => (curr && curr.id === fromId ? null : curr));
          setMessageAlert((curr) =>
            curr && curr.peer && curr.peer.id === fromId ? null : curr
          );
          setLikeAlert((curr) => (curr && curr.fromId === fromId ? null : curr));
        }

        setStatusNotice(`${fromName} eşleşmeyi kaldırdı ve sohbetten ayrıldı.`);
        remove(ref(dbRef.current, `${DB_ROOT}/unmatch_notices/${myId}/${n.fbKey}`));
      });
    });
  }, [entered, myId]);

  useEffect(() => {
    if (!entered || !dmPeer || !dmPeer.id) {
      setDmMessages([]);
      return;
    }
    if (!dbRef.current) return;
    const threadKey = buildDmThreadKey(myId, dmPeer.id);
    const threadRef = ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`);
    return onValue(threadRef, (snap) => {
      const val = snap.val() || {};
      const arr = Object.entries(val)
        .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
        .sort((a, b) => (a.ts || 0) - (b.ts || 0));
      setDmMessages(arr.slice(-100));
    });
  }, [entered, dmPeer, myId]);

  useEffect(() => {
    if (dmPeer && dmBottomRef.current) {
      dmBottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [dmMessages, dmPeer]);

  const activeUsersMap = useMemo(() => {
    const map = new Map();
    onlineUsers.forEach((u) => {
      if (u && u.id && !bannedUsers[u.id]) {
        map.set(u.id, u);
      }
    });
    if (entered && !isMyBanned) {
      map.set(myId, {
        id: myId,
        name: isFdAdmin ? "FD" : nickname.trim() || "Misafir",
        city: city.trim() || "Türkiye",
        gender,
        ageRange,
        intent,
        intentNote: intentNote.trim(),
        interests,
        isAdmin: isFdAdmin,
      });
    }
    return map;
  }, [
    onlineUsers,
    bannedUsers,
    entered,
    isMyBanned,
    myId,
    isFdAdmin,
    nickname,
    city,
    gender,
    ageRange,
    intent,
    intentNote,
    interests,
  ]);

  const onlineCount = activeUsersMap.size;

  const last24hLogins = useMemo(() => {
    const cutoff = nowTick - TWENTY_FOUR_HOURS_MS;
    return Object.values(recentLoginsMap || {})
      .filter((entry) => entry && entry.id && Number(entry.lastLoginAt || 0) >= cutoff)
      .sort((a, b) => Number(b.lastLoginAt || 0) - Number(a.lastLoginAt || 0));
  }, [recentLoginsMap, nowTick]);

  const candidateCards = useMemo(() => {
    const myCityClean = city.trim().toLocaleLowerCase("tr");
    return Array.from(activeUsersMap.values()).filter((u) => {
      if (u.id === myId) return false;
      if (skippedIds.includes(u.id)) return false;
      if (likedIds.includes(u.id)) return false;
      if (filterSameCity && myCityClean) {
        if ((u.city || "").trim().toLocaleLowerCase("tr") !== myCityClean) return false;
      }
      if (filterGender !== "Tümü" && u.gender !== filterGender) return false;
      if (filterAgeRange !== "Tümü" && u.ageRange !== filterAgeRange) return false;
      return true;
    });
  }, [
    activeUsersMap,
    myId,
    skippedIds,
    likedIds,
    city,
    filterSameCity,
    filterGender,
    filterAgeRange,
  ]);

  const currentCard = candidateCards[0] || null;

  const sharedInterestsCount = useMemo(() => {
    if (!currentCard || !Array.isArray(currentCard.interests)) return 0;
    return currentCard.interests.filter((tag) => interests.includes(tag)).length;
  }, [currentCard, interests]);

  const mutualMatches = useMemo(() => {
    return Array.from(activeUsersMap.values()).filter((u) => {
      if (u.id === myId) return false;
      const iLikedThem = likedIds.includes(u.id);
      const theyLikedMe = Boolean(incomingLikes && incomingLikes[u.id]);
      return iLikedThem && theyLikedMe;
    });
  }, [activeUsersMap, myId, likedIds, incomingLikes]);

  const totalUnread = useMemo(
    () => Object.values(unreadByPeer).reduce((acc, n) => acc + (Number(n) || 0), 0),
    [unreadByPeer]
  );

  useEffect(() => {
    if (!entered || !dbRef.current || mutualMatches.length === 0) return;

    const unsubs = mutualMatches.map((peer) => {
      const threadKey = buildDmThreadKey(myId, peer.id);
      const threadRef = ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`);

      return onValue(threadRef, (snap) => {
        const val = snap.val() || {};
        const entries = Object.entries(val)
          .map(([fbKey, item]) => ({ id: item?.id || fbKey, fbKey, ...item }))
          .sort((a, b) => (a.ts || 0) - (b.ts || 0));

        const isFirstSnapshot = !initialThreadLoadedRef.current.has(threadKey);
        if (isFirstSnapshot) {
          initialThreadLoadedRef.current.add(threadKey);
          entries.forEach((m) => {
            const uniqueKey = m.fbKey || m.id;
            if (uniqueKey) seenDmIdsRef.current.add(uniqueKey);
          });
          return;
        }

        entries.forEach((m) => {
          const uniqueKey = m.fbKey || m.id;
          if (!uniqueKey || seenDmIdsRef.current.has(uniqueKey)) return;
          seenDmIdsRef.current.add(uniqueKey);

          const isFromPeer = m.senderId && m.senderId !== myId;
          const isChatOpenWithPeer = dmPeer && dmPeer.id === peer.id;

          if (isFromPeer && !isChatOpenWithPeer) {
            setUnreadByPeer((prev) => ({
              ...prev,
              [peer.id]: (prev[peer.id] || 0) + 1,
            }));
            setMessageAlert({
              peer,
              text: m.text || "Yeni mesaj geldi",
            });
          }
        });
      });
    });

    return () => {
      unsubs.forEach((fn) => fn && fn());
    };
  }, [entered, mutualMatches, myId, dmPeer]);

  function toggleInterest(tag) {
    setInterests((prev) => {
      if (prev.includes(tag)) return prev.filter((x) => x !== tag);
      if (prev.length >= 4) return [...prev.slice(1), tag];
      return [...prev, tag];
    });
  }

  function handleCopyInvite() {
    const shareUrl =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://yanimda-five.vercel.app";
    const text = `Helal Date'e gel, fotoğrafsız ve sade eşleşelim: ${shareUrl}`;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedInvite(true);
    setStatusNotice("Davet metni ve bağlantı kopyalandı.");
    setTimeout(() => setCopiedInvite(false), 2000);
  }

  function openDmWithUser(targetUser) {
    if (!targetUser) return;
    setUnreadByPeer((prev) => {
      const next = { ...prev };
      delete next[targetUser.id];
      return next;
    });
    if (messageAlert && messageAlert.peer && messageAlert.peer.id === targetUser.id) {
      setMessageAlert(null);
    }
    setDmPeer(targetUser);
  }

  function handleUnmatch(targetUser) {
    if (!targetUser || !targetUser.id) return;
    const myDisplayName = isFdAdmin ? "FD" : nickname.trim();

    setLikedIds((prev) => prev.filter((id) => id !== targetUser.id));
    setUnreadByPeer((prev) => {
      const next = { ...prev };
      delete next[targetUser.id];
      return next;
    });
    if (dmPeer && dmPeer.id === targetUser.id) {
      setDmPeer(null);
    }
    if (messageAlert && messageAlert.peer && messageAlert.peer.id === targetUser.id) {
      setMessageAlert(null);
    }

    if (dbRef.current) {
      const threadKey = buildDmThreadKey(myId, targetUser.id);
      remove(ref(dbRef.current, `${DB_ROOT}/likes/${targetUser.id}/${myId}`));
      remove(ref(dbRef.current, `${DB_ROOT}/likes/${myId}/${targetUser.id}`));
      remove(ref(dbRef.current, `${DB_ROOT}/dms/${threadKey}`));
      push(ref(dbRef.current, `${DB_ROOT}/unmatch_notices/${targetUser.id}`), {
        fromId: myId,
        fromName: myDisplayName,
        ts: Date.now(),
      });
    }

    setUnmatchConfirmUser(null);
    setStatusNotice(`${targetUser.name} ile eşleşme kaldırıldı.`);
  }

  function handleEnter(e) {
    if (e) e.preventDefault();
    const trimmedNick = nickname.trim();
    const trimmedCity = city.trim();

    if (!trimmedNick) {
      setLoginError("Lütfen bir nick gir.");
      return;
    }
    if (!trimmedCity) {
      setLoginError("Lütfen şehir bilgisini gir.");
      return;
    }
    if (!gender) {
      setLoginError("Lütfen cinsiyet seç.");
      return;
    }
    if (!ageRange) {
      setLoginError("Lütfen yaş aralığı seç.");
      return;
    }

    if (isMyBanned && !isReservedFdName(trimmedNick)) {
      setLoginError("Bu hesap yönetici tarafından engellenmiştir.");
      return;
    }

    if (isReservedFdName(trimmedNick)) {
      const pass = fdPasswordInput.trim();
      if (pass.length < 4) {
        setLoginError("FD hesabı için en az 4 karakterli parola gir.");
        return;
      }
      const incomingHash = hashSecret(pass);
      if (!storedFdAuth || !storedFdAuth.passwordHash) {
        if (fdPasswordConfirm.trim() !== pass) {
          setLoginError("FD parola tekrarı eşleşmiyor.");
          return;
        }
        const authRecord = { passwordHash: incomingHash, ownerId: myId, createdAt: Date.now() };
        setStoredFdAuth(authRecord);
        if (typeof window !== "undefined") {
          window.localStorage.setItem(`${STORAGE_PREFIX}fd_auth`, JSON.stringify(authRecord));
        }
        if (dbRef.current) {
          set(ref(dbRef.current, `${DB_ROOT}/admin_config/fd`), authRecord);
        }
        setNickname("FD");
        setCity(trimmedCity);
        setIsFdAuthenticated(true);
        setLoginError("");
        setEntered(true);
        setStatusNotice("FD yönetici yetkisi aktif.");
        return;
      }
      if (incomingHash !== storedFdAuth.passwordHash) {
        setLoginError("FD kullanıcı adı korumalıdır. Parola hatalı.");
        return;
      }
      setNickname("FD");
      setCity(trimmedCity);
      setIsFdAuthenticated(true);
      setLoginError("");
      setEntered(true);
      setStatusNotice("FD yönetici yetkisi aktif.");
      return;
    }

    setIsFdAuthenticated(false);
    setNickname(trimmedNick);
    setCity(trimmedCity);
    setLoginError("");
    setEntered(true);
    setStatusNotice(`${trimmedNick} (${trimmedCity}, ${ageRange}) olarak giriş yapıldı.`);
  }

  function handleLogout() {
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/users/${myId}`));
    }
    setDmPeer(null);
    setMatchedUser(null);
    setLikeAlert(null);
    setMessageAlert(null);
    setUnmatchConfirmUser(null);
    setEntered(false);
  }

  function handlePassCard(target) {
    if (!target) return;
    setSkippedIds((prev) => [...prev, target.id]);
  }

  function handleLikeCard(target) {
    if (!target) return;
    setLikedIds((prev) => (prev.includes(target.id) ? prev : [...prev, target.id]));

    if (dbRef.current) {
      set(ref(dbRef.current, `${DB_ROOT}/likes/${target.id}/${myId}`), {
        fromId: myId,
        fromName: isFdAdmin ? "FD" : nickname.trim(),
        ts: Date.now(),
      });
    }

    if (incomingLikes && incomingLikes[target.id]) {
      setMatchedUser(target);
      setStatusNotice(`${target.name} ile karşılıklı eşleştiniz.`);
    } else {
      setStatusNotice(`${target.name} beğenildi.`);
    }
  }

  function handleDismissReport(rep) {
    if (!rep) return;
    const next = reportsList.filter((x) => x.id !== rep.id && x.fbKey !== rep.fbKey);
    setReportsList(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`${STORAGE_PREFIX}reports`, JSON.stringify(next));
    }
    if (dbRef.current) {
      const keyToDelete = rep.fbKey || rep.id;
      if (keyToDelete) remove(ref(dbRef.current, `${DB_ROOT}/reports/${keyToDelete}`));
    }
  }

  function handleSubmitReport(e) {
    e.preventDefault();
    if (!reportTargetUser) return;
    const entry = {
      id: "rep_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
      targetId: reportTargetUser.id,
      targetName: reportTargetUser.name,
      reporterId: myId,
      reporterName: isFdAdmin ? "FD" : nickname.trim(),
      reason: reportReason.trim() || "Uygunsuz davranış",
      ts: Date.now(),
    };
    if (dbRef.current) {
      push(ref(dbRef.current, `${DB_ROOT}/reports`), entry);
    } else {
      setReportsList((prev) => {
        const next = [entry, ...prev.slice(0, 79)];
        if (typeof window !== "undefined") {
          window.localStorage.setItem(`${STORAGE_PREFIX}reports`, JSON.stringify(next));
        }
        return next;
      });
    }
    setReportTargetUser(null);
    setReportReason("");
    setStatusNotice(`${reportTargetUser.name} şikayet edildi.`);
  }

  function handleBanUser(targetUser, repToClear = null) {
    if (!isFdAdmin || !targetUser || !targetUser.id || targetUser.id === myId) return;
    const banRec = {
      id: targetUser.id,
      name: targetUser.name || "Kullanıcı",
      bannedBy: "FD",
      bannedAt: Date.now(),
    };
    const nextBans = { ...bannedUsers, [targetUser.id]: banRec };
    setBannedUsers(nextBans);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`${STORAGE_PREFIX}banned_users`, JSON.stringify(nextBans));
    }
    if (dbRef.current) {
      set(ref(dbRef.current, `${DB_ROOT}/banned_users/${targetUser.id}`), banRec);
      remove(ref(dbRef.current, `${DB_ROOT}/users/${targetUser.id}`));
    }
    if (repToClear) handleDismissReport(repToClear);
    setStatusNotice(`${banRec.name} banlandı.`);
  }

  function handleUnbanUser(userId) {
    if (!isFdAdmin || !userId) return;
    setBannedUsers((prev) => {
      const next = { ...prev };
      delete next[userId];
      if (typeof window !== "undefined") {
        window.localStorage.setItem(`${STORAGE_PREFIX}banned_users`, JSON.stringify(next));
      }
      return next;
    });
    if (dbRef.current) {
      remove(ref(dbRef.current, `${DB_ROOT}/banned_users/${userId}`));
    }
    setStatusNotice("Ban kaldırıldı.");
  }

  function sendDirectText(rawText) {
    if (!dmPeer || !dmPeer.id || !String(rawText || "").trim()) return;
    const clean = String(rawText).trim();
    const msg = {
      id: "dm_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
      senderId: myId,
      senderName: isFdAdmin ? "FD" : nickname.trim(),
      recipientId: dmPeer.id,
      text: clean,
      ts: Date.now(),
    };
    if (dbRef.current) {
      push(ref(dbRef.current, `${DB_ROOT}/dms/${buildDmThreadKey(myId, dmPeer.id)}`), msg);
    } else {
      setDmMessages((prev) => [...prev.slice(-99), msg]);
    }
  }

  function handleSendDm(e) {
    e.preventDefault();
    if (!dmInput.trim()) return;
    const current = dmInput;
    setDmInput("");
    sendDirectText(current);
  }

  if (!entered) {
    const needsFirstTimeFdSetup = typingFdName && (!storedFdAuth || !storedFdAuth.passwordHash);

    return (
      <div className={`min-h-screen ${ui.page} flex flex-col justify-between p-5`}>
        <header className="max-w-md w-full mx-auto flex items-center justify-between pt-1">
          <div className="flex items-center gap-2">
            <HeartHandshake className="w-6 h-6 text-[#2d4939]" />
            <span className={`text-xl font-black tracking-tight ${ui.title}`}>Helal Date</span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${ui.card}`}>
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              {onlineCount} çevrimiçi
            </span>
            <button
              type="button"
              onClick={() => setDarkTheme((d) => !d)}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Tema"
            >
              {darkTheme ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        <main className="max-w-md w-full mx-auto my-auto py-4 space-y-4">
          <div className="text-center space-y-2">
            <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold text-[#2d4939] ${ui.card}`}>
              <Sparkles className="w-3.5 h-3.5" />
              Fotoğrafsız • Niyet Odaklı Tanışma
            </div>
            <h1 className={`text-3xl font-black tracking-tight ${ui.title}`}>
              Önce niyet,
              <br />
              sonra sohbet.
            </h1>
            <p className={`text-xs ${ui.muted} max-w-xs mx-auto leading-relaxed`}>
              Fotoğraf yok. Niyetini, ilgi alanlarını ve temel bilgilerini yazarak kartlara geç.
            </p>
          </div>

          <form
            onSubmit={handleEnter}
            className={`border rounded-3xl p-5 space-y-4 shadow-sm ${ui.card}`}
          >
            <div className="space-y-1.5">
              <label className={`block text-xs font-extrabold ${ui.title}`}>Nick</label>
              <input
                type="text"
                maxLength={20}
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  if (loginError) setLoginError("");
                }}
                placeholder="Örn: Sakin Yolcu"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-[#2d4939] ${ui.input}`}
              />
            </div>

            {typingFdName && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                  <Lock className="w-4 h-4" />
                  {needsFirstTimeFdSetup ? "FD Yönetici Parolası Oluştur" : "FD Parola Girişi"}
                </div>
                <input
                  type="password"
                  value={fdPasswordInput}
                  onChange={(e) => {
                    setFdPasswordInput(e.target.value);
                    if (loginError) setLoginError("");
                  }}
                  placeholder={needsFirstTimeFdSetup ? "Yeni FD parolası..." : "FD parolan..."}
                  className="w-full px-3.5 py-2 rounded-xl bg-white border border-amber-300 text-sm text-[#18201c]"
                />
                {needsFirstTimeFdSetup && (
                  <input
                    type="password"
                    value={fdPasswordConfirm}
                    onChange={(e) => {
                      setFdPasswordConfirm(e.target.value);
                      if (loginError) setLoginError("");
                    }}
                    placeholder="FD parolasını tekrar gir..."
                    className="w-full px-3.5 py-2 rounded-xl bg-white border border-amber-300 text-sm text-[#18201c]"
                  />
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label className={`block text-xs font-extrabold ${ui.title}`}>Şehir</label>
              <input
                type="text"
                maxLength={24}
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  if (loginError) setLoginError("");
                }}
                placeholder="Örn: Kocaeli, İstanbul, İzmir"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-[#2d4939] ${ui.input}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className={`block text-xs font-extrabold ${ui.title}`}>Cinsiyet</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {GENDERS.map((g) => {
                    const active = gender === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGender(g)}
                        className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                          active
                            ? "bg-[#2d4939] text-white border-[#2d4939]"
                            : ui.soft
                        }`}
                      >
                        {g}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className={`block text-xs font-extrabold ${ui.title}`}>Yaş Aralığı</label>
                <select
                  value={ageRange}
                  onChange={(e) => setAgeRange(e.target.value)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm font-bold focus:outline-none focus:border-[#2d4939] ${ui.input}`}
                >
                  {AGE_RANGES.map((ar) => (
                    <option key={ar} value={ar}>
                      {ar}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className={`block text-xs font-extrabold ${ui.title}`}>Niyetin</label>
              <div className="grid grid-cols-2 gap-1.5">
                {INTENT_OPTIONS.map((item) => {
                  const active = intent === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setIntent(item)}
                      className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition text-left ${
                        active ? "bg-[#2d4939] text-white border-[#2d4939]" : ui.soft
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                maxLength={90}
                value={intentNote}
                onChange={(e) => setIntentNote(e.target.value)}
                placeholder="Kısa niyet notu (isteğe bağlı, örn: Samimi ve ölçülü sohbet)"
                className={`w-full px-3.5 py-2 rounded-xl border text-xs focus:outline-none focus:border-[#2d4939] ${ui.input}`}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className={`block text-xs font-extrabold ${ui.title}`}>
                  İlgi Alanları (En fazla 4)
                </label>
                <span className={`text-[10px] font-bold ${ui.muted}`}>{interests.length}/4</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {INTEREST_OPTIONS.map((tag) => {
                  const active = interests.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleInterest(tag)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                        active ? "bg-[#2d4939] text-white border-[#2d4939]" : ui.soft
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {loginError && (
              <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2 text-center">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-[#2d4939] hover:bg-[#243c2e] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition"
            >
              <span>Giriş Yap ve Kartlara Başla</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </form>
        </main>

        <footer className={`max-w-md w-full mx-auto text-center text-[11px] ${ui.muted}`}>
          Helal Date • Fotoğrafsız niyet odaklı eşleşme alanı
        </footer>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${ui.page} flex flex-col justify-between pb-6`}>
      <div className="max-w-md w-full mx-auto p-4 space-y-4">
        <header className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2 min-w-0">
            <HeartHandshake className="w-6 h-6 text-[#2d4939] shrink-0" />
            <span className={`text-lg font-black tracking-tight truncate ${ui.title}`}>
              Helal Date
            </span>
            {isFdAdmin && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-amber-900 shrink-0">
                <Shield className="w-3 h-3" />
                FD
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold ${ui.card}`}>
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              {onlineCount}
            </span>
            <button
              type="button"
              onClick={handleCopyInvite}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Arkadaşını Davet Et"
            >
              {copiedInvite ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setDarkTheme((d) => !d)}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Tema"
            >
              {darkTheme ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className={`p-2 rounded-full border ${ui.card}`}
              title="Çıkış"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <div className={`flex items-center justify-between border rounded-2xl px-3.5 py-2.5 text-xs shadow-sm ${ui.card}`}>
          <div className="truncate">
            <span className={`font-bold ${ui.title}`}>{isFdAdmin ? "FD" : nickname.trim()}</span>{" "}
            <span className={ui.muted}>
              • {city.trim()} • {gender} • {ageRange} • {intent}
            </span>
          </div>
        </div>

        {likeAlert && (
          <div className="bg-rose-700 text-white rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs shadow-md">
            <button
              type="button"
              onClick={() => {
                setActiveTab("discover");
                setLikeAlert(null);
              }}
              className="flex items-center gap-2 text-left min-w-0 flex-1"
            >
              <Heart className="w-4 h-4 text-rose-200 fill-rose-200 shrink-0" />
              <span className="truncate">
                <strong>{likeAlert.fromName}</strong> seni beğendi! — Kartlara git
              </span>
            </button>
            <button
              type="button"
              onClick={() => setLikeAlert(null)}
              className="text-white/80 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {messageAlert && (
          <div className="bg-[#2d4939] text-white rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs shadow-md">
            <button
              type="button"
              onClick={() => openDmWithUser(messageAlert.peer)}
              className="flex items-center gap-2 text-left min-w-0 flex-1"
            >
              <Bell className="w-4 h-4 text-amber-300 shrink-0" />
              <span className="truncate">
                <strong>{messageAlert.peer.name}</strong>: &ldquo;{messageAlert.text}&rdquo; — Mesaj geldi (Aç)
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMessageAlert(null)}
              className="text-white/80 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {statusNotice && (
          <div className={`border rounded-2xl px-3.5 py-2 flex items-center justify-between text-xs shadow-sm ${ui.card}`}>
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice("")}
              className={ui.muted}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isFdAdmin && (
          <section className={`border border-amber-300 rounded-2xl p-3.5 space-y-3 shadow-sm ${ui.card}`}>
            <div className="text-xs font-extrabold text-amber-700 flex items-center gap-1.5">
              <Shield className="w-4 h-4" />
              FD Yönetim ({reportsList.length} Şikayet)
            </div>

            {reportsList.length === 0 ? (
              <p className={`text-xs ${ui.muted}`}>Aktif şikayet yok.</p>
            ) : (
              <div className="space-y-2 max-h-36 overflow-y-auto">
                {reportsList.map((rep) => (
                  <div
                    key={rep.fbKey || rep.id}
                    className={`border rounded-xl p-2.5 flex items-center justify-between gap-2 ${ui.soft}`}
                  >
                    <div className="min-w-0">
                      <div className={`text-xs font-bold truncate ${ui.title}`}>
                        {rep.targetName}{" "}
                        <span className={`font-normal ${ui.muted}`}>({rep.reporterName})</span>
                      </div>
                      <div className={`text-[11px] truncate ${ui.muted}`}>{rep.reason}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleBanUser({ id: rep.targetId, name: rep.targetName }, rep)}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-[11px] font-bold text-white flex items-center gap-1"
                      >
                        <Ban className="w-3 h-3" />
                        Banla
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDismissReport(rep)}
                        className={`p-1 rounded-lg border ${ui.soft}`}
                        title="Kapat"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className={`pt-2.5 border-t space-y-2 ${ui.divider}`}>
              <div className={`flex items-center justify-between text-xs font-extrabold ${ui.title}`}>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#2d4939]" />
                  Son 24 Saatte Giriş Yapanlar ({last24hLogins.length})
                </span>
              </div>

              {last24hLogins.length === 0 ? (
                <p className={`text-[11px] ${ui.muted}`}>Son 24 saatte giriş kaydı yok.</p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                  {last24hLogins.map((entry) => {
                    const isOnlineNow = activeUsersMap.has(entry.id);
                    const isBannedNow = Boolean(bannedUsers && bannedUsers[entry.id]);
                    return (
                      <div
                        key={entry.id}
                        className={`border rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] ${ui.soft}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isOnlineNow ? "bg-emerald-500" : "bg-slate-400"
                              }`}
                            />
                            <span className={`font-extrabold truncate ${ui.title}`}>
                              {entry.name}
                            </span>
                            {isBannedNow && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[10px]">
                                Banlı
                              </span>
                            )}
                          </div>
                          <div className={`truncate ${ui.muted}`}>
                            {entry.city || "Türkiye"} • {entry.gender || "Üye"} • {entry.ageRange || "–"} •{" "}
                            {formatRelativeLoginTime(entry.lastLoginAt)}
                          </div>
                        </div>

                        {entry.id !== myId && !isBannedNow && (
                          <button
                            type="button"
                            onClick={() => handleBanUser(entry)}
                            className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-[10px] font-bold text-white shrink-0"
                          >
                            Banla
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {Object.keys(bannedUsers).length > 0 && (
              <div className={`flex flex-wrap gap-1.5 pt-1 border-t ${ui.divider}`}>
                {Object.values(bannedUsers).map((b) => (
                  <span
                    key={b.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] ${ui.soft}`}
                  >
                    {b.name}
                    <button
                      type="button"
                      onClick={() => handleUnbanUser(b.id)}
                      className="font-bold text-emerald-700 underline"
                    >
                      Kaldır
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setActiveTab("discover")}
            className={`py-3 px-4 rounded-2xl border text-xs font-extrabold flex items-center justify-center gap-2 transition ${
              activeTab === "discover" ? ui.tabActive : ui.tabIdle
            }`}
          >
            <Heart className="w-4 h-4" />
            <span>Kartlar ({candidateCards.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("matches")}
            className={`py-3 px-4 rounded-2xl border text-xs font-extrabold flex items-center justify-center gap-2 transition ${
              activeTab === "matches" ? ui.tabActive : ui.tabIdle
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>Eşleşmeler ({mutualMatches.length})</span>
            {totalUnread > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                {totalUnread}
              </span>
            )}
          </button>
        </div>

        {activeTab === "discover" ? (
          <div className="space-y-3">
            <div className={`border rounded-2xl p-2.5 flex flex-wrap items-center gap-1.5 text-[11px] ${ui.card}`}>
              <span className={`inline-flex items-center gap-1 px-1.5 font-bold ${ui.muted}`}>
                <Filter className="w-3 h-3" />
                Filtre:
              </span>
              <button
                type="button"
                onClick={() => setFilterSameCity((s) => !s)}
                className={`px-2.5 py-1 rounded-full font-bold border transition ${
                  filterSameCity ? "bg-[#2d4939] text-white border-[#2d4939]" : ui.soft
                }`}
              >
                Aynı Şehir
              </button>
              <select
                value={filterGender}
                onChange={(e) => setFilterGender(e.target.value)}
                className={`px-2 py-1 rounded-full font-bold border ${ui.input}`}
              >
                <option value="Tümü">Cinsiyet: Tümü</option>
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <select
                value={filterAgeRange}
                onChange={(e) => setFilterAgeRange(e.target.value)}
                className={`px-2 py-1 rounded-full font-bold border ${ui.input}`}
              >
                <option value="Tümü">Yaş: Tümü</option>
                {AGE_RANGES.map((ar) => (
                  <option key={ar} value={ar}>
                    {ar}
                  </option>
                ))}
              </select>
            </div>

            {currentCard ? (
              <div className={`border rounded-3xl p-6 space-y-5 shadow-sm ${ui.card}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold ${ui.soft}`}>
                      {currentCard.gender || "Üye"} • {currentCard.ageRange || "23–27"}
                    </span>
                    {currentCard.intent && (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#2d4939]/10 text-[#2d4939] text-[11px] font-extrabold">
                        {currentCard.intent}
                      </span>
                    )}
                    {sharedInterestsCount > 0 && (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-extrabold">
                        {sharedInterestsCount} ortak ilgi
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setReportTargetUser(currentCard);
                        setReportReason("");
                      }}
                      className={`p-2 rounded-xl border text-amber-700 ${ui.soft}`}
                      title="Şikayet Et"
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                    {isFdAdmin && (
                      <button
                        type="button"
                        onClick={() => handleBanUser(currentCard)}
                        className="p-2 rounded-xl bg-rose-600 text-white"
                        title="Banla"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className={`py-5 text-center space-y-2.5 border-y ${ui.divider}`}>
                  <h2 className={`text-2xl font-black tracking-tight ${ui.title}`}>
                    {currentCard.name}
                  </h2>
                  <p className={`text-xs font-semibold inline-flex items-center justify-center gap-1 ${ui.muted}`}>
                    <MapPin className="w-3.5 h-3.5 text-[#2d4939]" />
                    {currentCard.city || "Türkiye"} • {currentCard.ageRange || "23–27"} yaş aralığı
                  </p>
                  {currentCard.intentNote && (
                    <p className={`text-xs font-medium italic max-w-xs mx-auto ${ui.title}`}>
                      &ldquo;{currentCard.intentNote}&rdquo;
                    </p>
                  )}
                  {Array.isArray(currentCard.interests) && currentCard.interests.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                      {currentCard.interests.map((tag) => {
                        const common = interests.includes(tag);
                        return (
                          <span
                            key={tag}
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                              common
                                ? "bg-[#2d4939] text-white border-[#2d4939]"
                                : ui.soft
                            }`}
                          >
                            {tag}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  <p className={`text-[11px] pt-1 ${ui.muted}`}>
                    Fotoğraf paylaşılmaz. Karşılıklı eşleşmede sohbet açılır.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => handlePassCard(currentCard)}
                    className={`py-3.5 rounded-2xl border text-sm font-extrabold flex items-center justify-center gap-2 transition ${ui.soft}`}
                  >
                    <X className="w-4 h-4" />
                    <span>Geç</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLikeCard(currentCard)}
                    className="py-3.5 rounded-2xl bg-[#2d4939] hover:bg-[#243c2e] text-white text-sm font-extrabold flex items-center justify-center gap-2 transition"
                  >
                    <Heart className="w-4 h-4" />
                    <span>Beğen</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className={`border rounded-3xl p-8 text-center space-y-3 shadow-sm ${ui.card}`}>
                <p className={`text-sm font-extrabold ${ui.title}`}>
                  Şu an gösterilecek yeni kart yok.
                </p>
                <p className={`text-xs ${ui.muted}`}>
                  Arkadaşına bağlantı göndererek aynı anda giriş yapabilirsiniz.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="px-4 py-2 rounded-xl bg-[#2d4939] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{copiedInvite ? "Kopyalandı" : "Davet Bağlantısını Kopyala"}</span>
                  </button>
                  {skippedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSkippedIds([])}
                      className={`px-4 py-2 rounded-xl border text-xs font-bold ${ui.soft}`}
                    >
                      Geçilen Kartları Sıfırla
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className={`border rounded-2xl p-3.5 space-y-2.5 shadow-sm ${ui.card}`}>
            {mutualMatches.length === 0 ? (
              <p className={`text-xs text-center py-8 ${ui.muted}`}>
                Henüz karşılıklı eşleşme yok. Kartlardan beğendiğin kişi de seni beğendiğinde burada görünür.
              </p>
            ) : (
              mutualMatches.map((mUser) => {
                const peerUnread = unreadByPeer[mUser.id] || 0;
                return (
                  <div
                    key={mUser.id}
                    className={`flex items-center justify-between gap-2 border rounded-xl px-3 py-2.5 ${ui.soft}`}
                  >
                    <div className="min-w-0">
                      <div className={`text-xs font-extrabold truncate ${ui.title}`}>
                        {mUser.name}
                      </div>
                      <div className={`text-[11px] truncate ${ui.muted}`}>
                        {mUser.city} • {mUser.gender} • {mUser.ageRange}
                        {mUser.intent ? ` • ${mUser.intent}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setUnmatchConfirmUser(mUser)}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 transition"
                        title="Eşleşmeyi Kaldır"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>Eşleşmeyi Kaldır</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openDmWithUser(mUser)}
                        className="px-3 py-1.5 rounded-xl bg-[#2d4939] hover:bg-[#243c2e] text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                      >
                        <span>Sohbet</span>
                        {peerUnread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                            {peerUnread}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      <footer className={`max-w-md w-full mx-auto text-center text-[11px] ${ui.muted}`}>
        Helal Date • Yanimda altyapısı
      </footer>

      {matchedUser && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className={`border rounded-3xl max-w-xs w-full p-5 text-center space-y-4 shadow-xl ${ui.card}`}>
            <h3 className={`text-lg font-black ${ui.title}`}>Karşılıklı Eşleşme</h3>
            <p className={`text-xs ${ui.muted}`}>
              <strong className={ui.title}>{matchedUser.name}</strong> ({matchedUser.city}) ile eşleştiniz.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMatchedUser(null)}
                className={`py-2.5 rounded-xl border text-xs font-bold ${ui.soft}`}
              >
                Devam Et
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = matchedUser;
                  setMatchedUser(null);
                  openDmWithUser(target);
                }}
                className="py-2.5 rounded-xl bg-[#2d4939] text-white text-xs font-bold"
              >
                Mesaj At
              </button>
            </div>
          </div>
        </div>
      )}

      {unmatchConfirmUser && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className={`border rounded-3xl max-w-xs w-full p-5 text-center space-y-4 shadow-xl ${ui.card}`}>
            <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-rose-50 text-rose-700 mx-auto">
              <UserMinus className="w-5 h-5" />
            </div>
            <h3 className={`text-base font-black ${ui.title}`}>Eşleşmeyi Kaldır</h3>
            <p className={`text-xs leading-relaxed ${ui.muted}`}>
              <strong className={ui.title}>{unmatchConfirmUser.name}</strong> ile olan eşleşmeni kaldırıp sohbetten ayrılmak istediğine emin misin? Karşı tarafa bildirim gidecektir.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setUnmatchConfirmUser(null)}
                className={`py-2.5 rounded-xl border text-xs font-bold ${ui.soft}`}
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => handleUnmatch(unmatchConfirmUser)}
                className="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                Evet, Kaldır
              </button>
            </div>
          </div>
        </div>
      )}

      {reportTargetUser && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className={`border rounded-2xl max-w-sm w-full p-4 space-y-3 shadow-xl ${ui.card}`}
          >
            <div className="flex items-center justify-between">
              <h3 className={`text-sm font-extrabold ${ui.title}`}>
                {reportTargetUser.name} Şikayet Et
              </h3>
              <button type="button" onClick={() => setReportTargetUser(null)}>
                <X className={`w-4 h-4 ${ui.muted}`} />
              </button>
            </div>
            <input
              type="text"
              maxLength={120}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Şikayet sebebi..."
              className={`w-full px-3.5 py-2 rounded-xl border text-xs ${ui.input}`}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setReportTargetUser(null)}
                className={`py-2 rounded-xl border text-xs font-bold ${ui.soft}`}
              >
                Vazgeç
              </button>
              <button
                type="submit"
                className="py-2 rounded-xl bg-[#2d4939] text-white text-xs font-bold"
              >
                Gönder
              </button>
            </div>
          </form>
        </div>
      )}

      {dmPeer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <div className={`border rounded-2xl max-w-md w-full p-4 space-y-3 shadow-xl ${ui.card}`}>
            <div className={`flex items-center justify-between border-b pb-2 gap-2 ${ui.divider}`}>
              <div className="min-w-0">
                <h3 className={`text-sm font-extrabold truncate ${ui.title}`}>{dmPeer.name}</h3>
                <p className={`text-[11px] truncate ${ui.muted}`}>
                  {dmPeer.city} • {dmPeer.gender} • {dmPeer.ageRange}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setUnmatchConfirmUser(dmPeer)}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1"
                  title="Eşleşmeyi Kaldır"
                >
                  <UserMinus className="w-3 h-3" />
                  <span>Eşleşmeyi Kaldır</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDmPeer(null)}
                  className={`p-1.5 rounded-lg border ${ui.soft}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="h-56 overflow-y-auto space-y-2 pr-1">
              {dmMessages.length === 0 ? (
                <div className="space-y-3 py-3">
                  <p className={`text-xs text-center ${ui.muted}`}>
                    {dmPeer.name} ile sohbeti başlat. Hazır bir soru seçebilirsin:
                  </p>
                  <div className="space-y-1.5">
                    {ICEBREAKERS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendDirectText(q)}
                        className={`w-full text-left px-3 py-2 rounded-xl border text-[11px] font-semibold hover:border-[#2d4939] transition ${ui.soft}`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                dmMessages.map((m) => {
                  const mine = m.senderId === myId;
                  return (
                    <div
                      key={m.fbKey || m.id}
                      className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`px-3 py-2 rounded-2xl text-xs max-w-[82%] ${
                          mine
                            ? "bg-[#2d4939] text-white rounded-br-sm"
                            : `${ui.soft} rounded-bl-sm`
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={dmBottomRef} />
            </div>

            <form onSubmit={handleSendDm} className="flex items-center gap-2">
              <input
                type="text"
                value={dmInput}
                onChange={(e) => setDmInput(e.target.value)}
                placeholder={`${dmPeer.name} kişisine mesaj yaz...`}
                className={`flex-1 px-3.5 py-2 rounded-xl border text-xs ${ui.input}`}
              />
              <button
                type="submit"
                className="p-2 rounded-xl bg-[#2d4939] text-white"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
