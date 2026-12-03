import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createClient } from '@supabase/supabase-js';
import './App.css';

const supabase = createClient(
  'https://pzplzdgdlnjfwbklxbfd.supabase.co',
  'sb_publishable_N3pli21Nl9PtLXeFkiuizg_W5Aw5MpM'
);

const clean = (v) => (v === null || v === undefined ? '' : String(v).trim());

const getPhotoUrl = (p) => {
  const u = p?.image_url || p?.photo_url || p?.avatar_url || p?.photo || p?.image;
  return typeof u === 'string' && u.trim() !== '' ? u.trim() : null;
};

const fmtDuration = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
};

const fmtDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const fmtRelative = (iso) => {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
};

const VIBE_META = {
  heart: { emoji: '💙', label: 'Heart' },
  sparkle: { emoji: '✨', label: 'Sparkle' },
  rocket: { emoji: '🚀', label: 'Rocket' },
  noodle: { emoji: '🍜', label: 'Maggi' },
};

function Avatar({ student, size = 34 }) {
  const [bad, setBad] = useState(false);
  const url = !bad ? getPhotoUrl(student) : null;
  const initials = clean(student?.name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();

  return (
    <span className="av" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      {url ? (
        <img src={url} alt={student?.name || ''} onError={() => setBad(true)} />
      ) : (
        initials || '?'
      )}
    </span>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [students, setStudents] = useState([]);
  const [events, setEvents] = useState([]);
  const [confessions, setConfessions] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [profileLikes, setProfileLikes] = useState([]);
  const [profileVibes, setProfileVibes] = useState([]);
  const [nicknames, setNicknames] = useState([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState('');
  const [lastSynced, setLastSynced] = useState(null);

  const [tab, setTab] = useState('overview');
  const [range, setRange] = useState('all'); // '24h' | '7d' | '30d' | 'all'
  const [houseFilter, setHouseFilter] = useState('All');
  const [profileSearch, setProfileSearch] = useState('');
  const [viewerFilter, setViewerFilter] = useState('all');
  const [targetFilter, setTargetFilter] = useState('all');
  const [mutualOnly, setMutualOnly] = useState(false);
  const [stitchDevices, setStitchDevices] = useState(true);
  const [eventTypeFilter, setEventTypeFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [expandedEventId, setExpandedEventId] = useState(null);

  // Likes & Vibes Tab Filters
  const [lvSubTab, setLvSubTab] = useState('likes'); // 'likes' | 'vibes'
  const [likeActorFilter, setLikeActorFilter] = useState('all');
  const [likeTargetFilter, setLikeTargetFilter] = useState('all');
  const [mutualLikesOnly, setMutualLikesOnly] = useState(false);
  const [vibeSenderFilter, setVibeSenderFilter] = useState('all');
  const [vibeRecipientFilter, setVibeRecipientFilter] = useState('all');
  const [vibeTypeFilter, setVibeTypeFilter] = useState('all');

  // Nicknames Tab Filter
  const [nickSearch, setNickSearch] = useState('');

  // Supabase Auth session listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data?.session || null);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession || null);
      setAuthLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleSignIn = async (e) => {
    e.preventDefault();
    setAuthError('');
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
    } catch (err) {
      setAuthError(err?.message || 'Invalid admin credentials.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setEvents([]);
    setConfessions([]);
    setSubmissions([]);
    setProfileLikes([]);
    setProfileVibes([]);
    setNicknames([]);
  };

  // Paginated fetch helper so tables with >1,000 rows load completely
  const fetchPaginated = useCallback(async (table, selectCols, orderCol = 'created_at', maxRows = 10000) => {
    let rows = [];
    let from = 0;
    const step = 1000;
    while (from < maxRows) {
      const { data, error } = await supabase
        .from(table)
        .select(selectCols)
        .order(orderCol, { ascending: false })
        .range(from, from + step - 1);

      if (error) throw error;
      if (!data || data.length === 0) break;
      rows = rows.concat(data);
      if (data.length < step) break;
      from += step;
    }
    return rows;
  }, []);

  // Fetch all tables
  const loadAllInsights = useCallback(async () => {
    if (!session) return;
    setLoadingData(true);
    setDataError('');

    try {
      const [studRes, confRes, subRes] = await Promise.all([
        supabase.from('student').select('*').order('name', { ascending: true }),
        supabase
          .from('confessions')
          .select('id, student_id, title, message, created_at')
          .order('created_at', { ascending: false }),
        supabase.from('submissions').select('*').order('created_at', { ascending: false }),
      ]);

      if (studRes.error) throw studRes.error;
      setStudents(studRes.data || []);
      if (!confRes.error) setConfessions(confRes.data || []);
      if (!subRes.error) setSubmissions(subRes.data || []);

      const [allActivity, allLikes, allVibes, allNicknames] = await Promise.all([
        fetchPaginated('user_activity', '*', 'created_at', 10000),
        fetchPaginated('profile_likes', 'id, target_student_id, liker_student_id, created_at', 'created_at', 10000).catch(() => []),
        fetchPaginated('profile_vibes', 'id, target_student_id, sender_student_id, vibe_key, created_at', 'created_at', 20000).catch(() => []),
        fetchPaginated('nicknames', 'id, target_student_id, author_student_id, nickname, created_at', 'created_at', 5000).catch(() => []),
      ]);

      setEvents(allActivity);
      setProfileLikes(allLikes);
      setProfileVibes(allVibes);
      setNicknames(allNicknames);
      setLastSynced(new Date().toISOString());
    } catch (err) {
      console.error('Insights fetch error:', err);
      setDataError(
        err?.message ||
          'Failed to fetch analytics. Ensure Supabase SQL grants SELECT to authenticated.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [session, fetchPaginated]);

  useEffect(() => {
    if (session) loadAllInsights();
  }, [session, loadAllInsights]);

  // Student lookup map
  const studentMap = useMemo(() => {
    const m = new Map();
    students.forEach((s) => m.set(String(s.id), s));
    return m;
  }, [students]);

  // Map device_id -> known student_id (for stitching guest views to logged-in users)
  const deviceToStudentMap = useMemo(() => {
    const map = new Map();
    events.forEach((ev) => {
      const devId = ev?.meta?.device_id;
      if (devId && ev.viewer_id !== null && ev.viewer_id !== undefined) {
        if (!map.has(devId)) map.set(devId, String(ev.viewer_id));
      }
    });
    return map;
  }, [events]);

  // Timeframe cutoff helper
  const isWithinRange = useCallback(
    (iso) => {
      if (range === 'all') return true;
      if (!iso) return false;
      const now = Date.now();
      const cutoffMs =
        range === '24h'
          ? 24 * 3600 * 1000
          : range === '7d'
            ? 7 * 24 * 3600 * 1000
            : 30 * 24 * 3600 * 1000;
      return now - new Date(iso).getTime() <= cutoffMs;
    },
    [range]
  );

  // Filter datasets by selected timeframe
  const filteredEvents = useMemo(
    () => events.filter((ev) => isWithinRange(ev.created_at)),
    [events, isWithinRange]
  );

  const filteredLikes = useMemo(
    () => profileLikes.filter((row) => isWithinRange(row.created_at)),
    [profileLikes, isWithinRange]
  );

  const filteredVibes = useMemo(
    () => profileVibes.filter((row) => isWithinRange(row.created_at)),
    [profileVibes, isWithinRange]
  );

  const filteredNicknames = useMemo(
    () => nicknames.filter((row) => isWithinRange(row.created_at)),
    [nicknames, isWithinRange]
  );

  // Helper to resolve effective viewer (direct viewer_id or stitched device_id)
  const resolveViewer = useCallback(
    (ev) => {
      if (ev.viewer_id !== null && ev.viewer_id !== undefined) {
        const s = studentMap.get(String(ev.viewer_id));
        return {
          id: String(ev.viewer_id),
          name: s?.name || `Student #${ev.viewer_id}`,
          student: s || null,
          stitched: false,
          isGuest: false,
        };
      }
      const devId = ev?.meta?.device_id;
      if (stitchDevices && devId && deviceToStudentMap.has(devId)) {
        const sid = deviceToStudentMap.get(devId);
        const s = studentMap.get(sid);
        return {
          id: sid,
          name: s?.name || `Student #${sid}`,
          student: s || null,
          stitched: true,
          isGuest: false,
        };
      }
      return {
        id: devId ? `guest:${devId}` : 'guest:unknown',
        name: devId ? `Guest (${devId.slice(-5)})` : 'Guest',
        student: null,
        stitched: false,
        isGuest: true,
      };
    },
    [studentMap, deviceToStudentMap, stitchDevices]
  );

  // Core computed analytics (Views, Likes, Vibes, Nicknames, Trends)
  const analytics = useMemo(() => {
    const profileViews = filteredEvents.filter((e) => e.event_type === 'profile_view');
    const profileDwells = filteredEvents.filter((e) => e.event_type === 'profile_dwell');
    const loginsSuccess = filteredEvents.filter((e) => e.event_type === 'login_success');
    const loginsFailed = filteredEvents.filter((e) => e.event_type === 'login_failed');
    const searches = filteredEvents.filter((e) => e.event_type === 'search_query');
    const storyReads = filteredEvents.filter((e) => e.event_type === 'story_read');
    const photoViews = filteredEvents.filter((e) => e.event_type === 'photo_view');
    const creativeReads = filteredEvents.filter((e) => e.event_type === 'creative_read');
    const lockedAttempts = filteredEvents.filter((e) => e.event_type === 'locked_content_attempt');

    const uniqueDevices = new Set(
      filteredEvents.map((e) => e?.meta?.device_id).filter(Boolean)
    );
    const uniqueSessions = new Set(
      filteredEvents.map((e) => e?.meta?.session_id).filter(Boolean)
    );
    const activeLoggedInIds = new Set(
      filteredEvents
        .map((e) => (e.viewer_id !== null && e.viewer_id !== undefined ? String(e.viewer_id) : null))
        .filter(Boolean)
    );

    const totalDwellSec = profileDwells.reduce(
      (acc, e) => acc + (Number(e?.meta?.duration_sec) || 0),
      0
    );
    const avgDwellSec = profileDwells.length ? Math.round(totalDwellSec / profileDwells.length) : 0;

    // Global vibe breakdown
    const globalVibeCounts = { heart: 0, sparkle: 0, rocket: 0, noodle: 0 };
    filteredVibes.forEach((v) => {
      if (v.vibe_key in globalVibeCounts) globalVibeCounts[v.vibe_key] += 1;
    });

    // 1. Per-profile stats (Views + Likes + Vibes + Nicknames)
    const profileStatsMap = new Map();
    students.forEach((s) => {
      profileStatsMap.set(String(s.id), {
        student: s,
        totalViews: 0,
        loggedInViews: 0,
        guestViews: 0,
        uniqueViewers: new Set(),
        totalDwellSec: 0,
        dwellCount: 0,
        lastViewedAt: null,
        viewerCounts: new Map(),
        likesCount: 0,
        vibeCounts: { heart: 0, sparkle: 0, rocket: 0, noodle: 0 },
        totalVibesCount: 0,
        nicknamesCount: 0,
      });
    });

    profileViews.forEach((ev) => {
      const tid = String(ev.target_student_id);
      if (!profileStatsMap.has(tid)) return;
      const entry = profileStatsMap.get(tid);
      const viewer = resolveViewer(ev);

      entry.totalViews += 1;
      if (viewer.isGuest) entry.guestViews += 1;
      else entry.loggedInViews += 1;
      entry.uniqueViewers.add(viewer.id);

      if (!entry.lastViewedAt || new Date(ev.created_at) > new Date(entry.lastViewedAt)) {
        entry.lastViewedAt = ev.created_at;
      }

      const prevV = entry.viewerCounts.get(viewer.id) || {
        viewer,
        count: 0,
      };
      prevV.count += 1;
      entry.viewerCounts.set(viewer.id, prevV);
    });

    profileDwells.forEach((ev) => {
      const tid = String(ev.target_student_id);
      if (!profileStatsMap.has(tid)) return;
      const entry = profileStatsMap.get(tid);
      entry.totalDwellSec += Number(ev?.meta?.duration_sec) || 0;
      entry.dwellCount += 1;
    });

    filteredLikes.forEach((like) => {
      const tid = String(like.target_student_id);
      if (!profileStatsMap.has(tid)) return;
      profileStatsMap.get(tid).likesCount += 1;
    });

    filteredVibes.forEach((vibe) => {
      const tid = String(vibe.target_student_id);
      if (!profileStatsMap.has(tid)) return;
      const entry = profileStatsMap.get(tid);
      if (vibe.vibe_key in entry.vibeCounts) {
        entry.vibeCounts[vibe.vibe_key] += 1;
      }
      entry.totalVibesCount += 1;
    });

    filteredNicknames.forEach((nick) => {
      const tid = String(nick.target_student_id);
      if (!profileStatsMap.has(tid)) return;
      profileStatsMap.get(tid).nicknamesCount += 1;
    });

    const profileLeaderboard = Array.from(profileStatsMap.values())
      .map((item) => {
        const admirers = Array.from(item.viewerCounts.values()).sort((a, b) => b.count - a.count);
        return {
          ...item,
          uniqueViewerCount: item.uniqueViewers.size,
          avgDwellSec: item.dwellCount ? Math.round(item.totalDwellSec / item.dwellCount) : 0,
          topAdmirer: admirers[0] || null,
          admirers,
        };
      })
      .sort(
        (a, b) =>
          b.totalViews - a.totalViews ||
          b.likesCount - a.likesCount ||
          b.totalVibesCount - a.totalVibesCount
      );

    // 2. Who liked whom (with mutual detection)
    const likeEdgeSet = new Set(
      filteredLikes.map((l) => `${String(l.liker_student_id)}->${String(l.target_student_id)}`)
    );

    const likePairs = filteredLikes
      .map((l) => {
        const likerId = String(l.liker_student_id);
        const targetId = String(l.target_student_id);
        const liker = studentMap.get(likerId) || null;
        const target = studentMap.get(targetId) || null;
        return {
          id: l.id,
          likerId,
          liker,
          likerName: liker?.name || `ID #${likerId}`,
          targetId,
          target,
          targetName: target?.name || `ID #${targetId}`,
          isMutual: likeEdgeSet.has(`${targetId}->${likerId}`),
          createdAt: l.created_at,
        };
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    // 3. Who sent which vibes to whom & how much (grouped by sender -> recipient)
    const vibePairMap = new Map();
    filteredVibes.forEach((v) => {
      const senderId =
        v.sender_student_id !== null && v.sender_student_id !== undefined && String(v.sender_student_id) !== ''
          ? String(v.sender_student_id)
          : 'guest';
      const targetId = String(v.target_student_id);
      const key = `${senderId}->${targetId}`;

      const sender = senderId !== 'guest' ? studentMap.get(senderId) || null : null;
      const target = studentMap.get(targetId) || null;

      const cur = vibePairMap.get(key) || {
        key,
        senderId,
        sender,
        senderName:
          senderId === 'guest'
            ? 'Guest / Not Logged In'
            : sender?.name || `ID #${senderId}`,
        targetId,
        target,
        targetName: target?.name || `ID #${targetId}`,
        counts: { heart: 0, sparkle: 0, rocket: 0, noodle: 0 },
        total: 0,
        lastSentAt: null,
      };

      if (v.vibe_key in cur.counts) {
        cur.counts[v.vibe_key] += 1;
      }
      cur.total += 1;
      if (!cur.lastSentAt || new Date(v.created_at) > new Date(cur.lastSentAt)) {
        cur.lastSentAt = v.created_at;
      }

      vibePairMap.set(key, cur);
    });

    const vibePairs = Array.from(vibePairMap.values()).sort(
      (a, b) => b.total - a.total || new Date(b.lastSentAt) - new Date(a.lastSentAt)
    );

    // 4. Who watched whose profile (Viewer -> Target pairs)
    const pairMap = new Map();
    const directedLookup = new Set();

    profileViews.forEach((ev) => {
      const tid = String(ev.target_student_id);
      const target = studentMap.get(tid);
      if (!target) return;

      const viewer = resolveViewer(ev);
      const pairKey = `${viewer.id}->${tid}`;

      if (!viewer.isGuest) {
        directedLookup.add(`${viewer.id}->${tid}`);
      }

      const cur = pairMap.get(pairKey) || {
        key: pairKey,
        viewer,
        target,
        views: 0,
        dwellSec: 0,
        sources: new Set(),
        lastViewedAt: null,
        stitchedAny: false,
      };

      cur.views += 1;
      if (viewer.stitched) cur.stitchedAny = true;
      if (ev?.meta?.source) cur.sources.add(ev.meta.source);
      if (!cur.lastViewedAt || new Date(ev.created_at) > new Date(cur.lastViewedAt)) {
        cur.lastViewedAt = ev.created_at;
      }
      pairMap.set(pairKey, cur);
    });

    profileDwells.forEach((ev) => {
      const tid = String(ev.target_student_id);
      const viewer = resolveViewer(ev);
      const pairKey = `${viewer.id}->${tid}`;
      if (pairMap.has(pairKey)) {
        pairMap.get(pairKey).dwellSec += Number(ev?.meta?.duration_sec) || 0;
      }
    });

    const watchPairs = Array.from(pairMap.values())
      .map((p) => ({
        ...p,
        sourcesList: Array.from(p.sources),
        isMutual: !p.viewer.isGuest && directedLookup.has(`${p.target.id}->${p.viewer.id}`),
      }))
      .sort((a, b) => b.views - a.views || new Date(b.lastViewedAt) - new Date(a.lastViewedAt));

    // 5. Most active viewers
    const activeUserMap = new Map();
    filteredEvents.forEach((ev) => {
      const viewer = resolveViewer(ev);
      if (viewer.isGuest) return;
      const cur = activeUserMap.get(viewer.id) || {
        viewer,
        totalEvents: 0,
        profilesViewed: 0,
        uniqueProfiles: new Set(),
        dwellSec: 0,
        logins: 0,
        lastActive: null,
      };
      cur.totalEvents += 1;
      if (ev.event_type === 'profile_view') {
        cur.profilesViewed += 1;
        if (ev.target_student_id) cur.uniqueProfiles.add(String(ev.target_student_id));
      }
      if (ev.event_type === 'profile_dwell') {
        cur.dwellSec += Number(ev?.meta?.duration_sec) || 0;
      }
      if (ev.event_type === 'login_success') {
        cur.logins += 1;
      }
      if (!cur.lastActive || new Date(ev.created_at) > new Date(cur.lastActive)) {
        cur.lastActive = ev.created_at;
      }
      activeUserMap.set(viewer.id, cur);
    });

    const mostActiveStudents = Array.from(activeUserMap.values())
      .map((u) => ({ ...u, uniqueProfileCount: u.uniqueProfiles.size }))
      .sort((a, b) => b.profilesViewed - a.profilesViewed || b.totalEvents - a.totalEvents);

    // 6. Hourly & Daily distributions
    const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }));
    const dailyMap = new Map();
    filteredEvents.forEach((ev) => {
      const d = new Date(ev.created_at);
      if (Number.isNaN(d.getTime())) return;
      hourly[d.getHours()].count += 1;
      const dayKey = d.toISOString().slice(0, 10);
      dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + 1);
    });

    const daily = Array.from(dailyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14)
      .map(([date, count]) => ({ date, count }));

    // 7. Navigation sources, devices & themes
    const sourceCounts = new Map();
    profileViews.forEach((ev) => {
      const src = ev?.meta?.source || 'unknown';
      sourceCounts.set(src, (sourceCounts.get(src) || 0) + 1);
    });
    const topSources = Array.from(sourceCounts.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count);

    const deviceCounts = { mobile: 0, desktop: 0, tablet: 0 };
    const themeCounts = { dark: 0, light: 0 };
    filteredEvents
      .filter((e) => e.event_type === 'session_start')
      .forEach((ev) => {
        const dt = ev?.meta?.device_type;
        if (dt && dt in deviceCounts) deviceCounts[dt] += 1;
        const th = ev?.meta?.theme;
        if (th && th in themeCounts) themeCounts[th] += 1;
      });

    // 8. Search queries aggregated
    const searchMap = new Map();
    searches.forEach((ev) => {
      const q = clean(ev?.meta?.query).toLowerCase();
      if (!q) return;
      const viewer = resolveViewer(ev);
      const cur = searchMap.get(q) || {
        query: ev.meta.query,
        count: 0,
        lastResults: ev?.meta?.results_count ?? 0,
        searchers: new Set(),
        lastAt: ev.created_at,
      };
      cur.count += 1;
      cur.searchers.add(viewer.name);
      if (new Date(ev.created_at) > new Date(cur.lastAt)) {
        cur.lastAt = ev.created_at;
        cur.lastResults = ev?.meta?.results_count ?? cur.lastResults;
      }
      searchMap.set(q, cur);
    });
    const topSearches = Array.from(searchMap.values())
      .map((s) => ({ ...s, searchersList: Array.from(s.searchers) }))
      .sort((a, b) => b.count - a.count);

    // 9. Content engagement aggregated
    const contentMap = new Map();
    [...storyReads, ...photoViews, ...creativeReads].forEach((ev) => {
      const title = ev?.meta?.title || ev?.meta?.caption || `Item #${ev?.meta?.item_id || '?'}`;
      const key = `${ev.event_type}:${title}`;
      const cur = contentMap.get(key) || {
        type: ev.event_type.replace('_read', '').replace('_view', ''),
        title,
        author: ev.target_student_id ? studentMap.get(String(ev.target_student_id)) : null,
        views: 0,
      };
      cur.views += 1;
      contentMap.set(key, cur);
    });
    const topContent = Array.from(contentMap.values()).sort((a, b) => b.views - a.views);

    return {
      totalEvents: filteredEvents.length,
      profileViewCount: profileViews.length,
      avgDwellSec,
      totalDwellSec,
      uniqueDeviceCount: uniqueDevices.size,
      uniqueSessionCount: uniqueSessions.size,
      activeStudentCount: activeLoggedInIds.size,
      loginSuccessCount: loginsSuccess.length,
      loginFailedCount: loginsFailed.length,
      lockedAttemptCount: lockedAttempts.length,
      globalVibeCounts,
      profileLeaderboard,
      likePairs,
      vibePairs,
      watchPairs,
      mostActiveStudents,
      hourly,
      daily,
      topSources,
      deviceCounts,
      themeCounts,
      topSearches,
      topContent,
      loginsFailed,
      loginsSuccess,
    };
  }, [
    filteredEvents,
    filteredLikes,
    filteredVibes,
    filteredNicknames,
    students,
    studentMap,
    resolveViewer,
  ]);

  // Filtered Profile Leaderboard
  const visibleProfiles = useMemo(() => {
    const q = profileSearch.trim().toLowerCase();
    return analytics.profileLeaderboard.filter((item) => {
      if (houseFilter !== 'All' && clean(item.student.house) !== houseFilter) return false;
      if (!q) return true;
      return [item.student.name, item.student.house, item.student.section, item.student.roll_no].some(
        (v) => clean(v).toLowerCase().includes(q)
      );
    });
  }, [analytics.profileLeaderboard, houseFilter, profileSearch]);

  // Filtered Who Watched Whom pairs
  const visiblePairs = useMemo(() => {
    return analytics.watchPairs.filter((p) => {
      if (mutualOnly && !p.isMutual) return false;
      if (viewerFilter !== 'all' && p.viewer.id !== viewerFilter) return false;
      if (targetFilter !== 'all' && String(p.target.id) !== targetFilter) return false;
      return true;
    });
  }, [analytics.watchPairs, mutualOnly, viewerFilter, targetFilter]);

  // Filtered Like pairs
  const visibleLikePairs = useMemo(() => {
    return analytics.likePairs.filter((p) => {
      if (mutualLikesOnly && !p.isMutual) return false;
      if (likeActorFilter !== 'all' && p.likerId !== likeActorFilter) return false;
      if (likeTargetFilter !== 'all' && p.targetId !== likeTargetFilter) return false;
      return true;
    });
  }, [analytics.likePairs, mutualLikesOnly, likeActorFilter, likeTargetFilter]);

  // Filtered Vibe pairs
  const visibleVibePairs = useMemo(() => {
    return analytics.vibePairs.filter((p) => {
      if (vibeSenderFilter !== 'all' && p.senderId !== vibeSenderFilter) return false;
      if (vibeRecipientFilter !== 'all' && p.targetId !== vibeRecipientFilter) return false;
      if (vibeTypeFilter !== 'all' && (p.counts[vibeTypeFilter] || 0) === 0) return false;
      return true;
    });
  }, [analytics.vibePairs, vibeSenderFilter, vibeRecipientFilter, vibeTypeFilter]);

  // Resolved & filtered Nicknames
  const visibleNicknames = useMemo(() => {
    const q = nickSearch.trim().toLowerCase();
    return filteredNicknames
      .map((n) => {
        const target = studentMap.get(String(n.target_student_id)) || null;
        const author = studentMap.get(String(n.author_student_id)) || null;
        return {
          ...n,
          target,
          targetName: target?.name || `ID #${n.target_student_id}`,
          author,
          authorName: author?.name || `ID #${n.author_student_id}`,
        };
      })
      .filter((n) => {
        if (!q) return true;
        return [n.nickname, n.targetName, n.authorName].some((v) =>
          clean(v).toLowerCase().includes(q)
        );
      });
  }, [filteredNicknames, studentMap, nickSearch]);

  // Selected student dossier data
  const selectedDossier = useMemo(() => {
    if (!selectedStudentId) return null;
    const sid = String(selectedStudentId);
    const entry = analytics.profileLeaderboard.find((p) => String(p.student.id) === sid);
    if (!entry) return null;

    const watchedOthers = analytics.watchPairs.filter((p) => p.viewer.id === sid);
    const likedBy = analytics.likePairs.filter((p) => p.targetId === sid);
    const likedOthers = analytics.likePairs.filter((p) => p.likerId === sid);
    const vibesReceived = analytics.vibePairs.filter((p) => p.targetId === sid);
    const vibesSent = analytics.vibePairs.filter((p) => p.senderId === sid);

    const nicknamesReceived = filteredNicknames
      .filter((n) => String(n.target_student_id) === sid)
      .map((n) => ({
        ...n,
        author: studentMap.get(String(n.author_student_id)) || null,
        authorName: studentMap.get(String(n.author_student_id))?.name || `ID #${n.author_student_id}`,
      }));

    const nicknamesGiven = filteredNicknames
      .filter((n) => String(n.author_student_id) === sid)
      .map((n) => ({
        ...n,
        target: studentMap.get(String(n.target_student_id)) || null,
        targetName: studentMap.get(String(n.target_student_id))?.name || `ID #${n.target_student_id}`,
      }));

    const studentConfessions = confessions.filter((c) => String(c.student_id) === sid);

    return {
      ...entry,
      watchedOthers,
      likedBy,
      likedOthers,
      vibesReceived,
      vibesSent,
      nicknamesReceived,
      nicknamesGiven,
      studentConfessions,
    };
  }, [selectedStudentId, analytics, filteredNicknames, confessions, studentMap]);

  const handleDeleteConfession = async (id) => {
    if (!window.confirm('Delete this confession permanently from Supabase?')) return;
    const { error } = await supabase.from('confessions').delete().eq('id', id);
    if (!error) {
      setConfessions((prev) => prev.filter((c) => c.id !== id));
    }
  };

  const handleDeleteNickname = async (id) => {
    if (!window.confirm('Remove this nickname permanently from Supabase?')) return;
    const { error } = await supabase.from('nicknames').delete().eq('id', id);
    if (!error) {
      setNicknames((prev) => prev.filter((n) => n.id !== id));
    }
  };

  const handleExportJson = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      range,
      summary: {
        total_events: analytics.totalEvents,
        profile_views: analytics.profileViewCount,
        total_likes: filteredLikes.length,
        total_vibes: filteredVibes.length,
        total_nicknames: filteredNicknames.length,
        unique_devices: analytics.uniqueDeviceCount,
        active_students: analytics.activeStudentCount,
      },
      top_profiles: analytics.profileLeaderboard.map((p) => ({
        id: p.student.id,
        name: p.student.name,
        house: p.student.house,
        total_views: p.totalViews,
        unique_viewers: p.uniqueViewerCount,
        likes: p.likesCount,
        vibes: p.vibeCounts,
        total_vibes: p.totalVibesCount,
        nicknames: p.nicknamesCount,
        avg_dwell_sec: p.avgDwellSec,
        top_admirer: p.topAdmirer?.viewer?.name || null,
      })),
      who_liked_whom: analytics.likePairs.map((l) => ({
        liker: l.likerName,
        target: l.targetName,
        mutual: l.isMutual,
        created_at: l.createdAt,
      })),
      who_sent_vibes_to_whom: analytics.vibePairs.map((v) => ({
        sender: v.senderName,
        recipient: v.targetName,
        counts: v.counts,
        total: v.total,
        last_sent_at: v.lastSentAt,
      })),
      nicknames_unmasked: filteredNicknames.map((n) => ({
        id: n.id,
        for_student: studentMap.get(String(n.target_student_id))?.name || `ID #${n.target_student_id}`,
        nickname: n.nickname,
        given_by: studentMap.get(String(n.author_student_id))?.name || `ID #${n.author_student_id}`,
        created_at: n.created_at,
      })),
      who_watched_whom: analytics.watchPairs.map((p) => ({
        viewer: p.viewer.name,
        target: p.target.name,
        views: p.views,
        dwell_sec: p.dwellSec,
        mutual: p.isMutual,
        last_viewed_at: p.lastViewedAt,
      })),
      confessions_unmasked: confessions.map((c) => ({
        id: c.id,
        author: studentMap.get(String(c.student_id))?.name || `ID #${c.student_id}`,
        title: c.title,
        message: c.message,
        created_at: c.created_at,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chronicle-insights-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authLoading) {
    return (
      <div className="auth-shell">
        <div className="spinner" />
      </div>
    );
  }

  // Admin Login Screen
  if (!session) {
    return (
      <div className="auth-shell">
        <form className="auth-card" onSubmit={handleSignIn}>
          <div className="badge">ADMIN ONLY · RLS PROTECTED</div>
          <h1>Chronicle Insights</h1>
          <p className="muted">
            Sign in with your Supabase Admin email &amp; password to unlock full batch analytics,
            likes &amp; vibes graphs, unmasked nicknames, and confessions.
          </p>

          <label className="lbl">
            Admin Email
            <input
              type="email"
              required
              placeholder="admin@jnv.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          <label className="lbl">
            Password
            <input
              type="password"
              required
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {authError && <div className="err-box">{authError}</div>}

          <button type="submit" className="btn primary full" disabled={signingIn}>
            {signingIn ? 'Authenticating…' : 'Unlock Command Center →'}
          </button>
        </form>
      </div>
    );
  }

  const maxHourly = Math.max(1, ...analytics.hourly.map((h) => h.count));
  const maxDaily = Math.max(1, ...analytics.daily.map((d) => d.count));

  return (
    <div className="dash">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <span className="logo-dot" />
          <div>
            <h1>Chronicle Insights</h1>
            <small>
              JNV Varanasi 2025–27 · {students.length} Students ·{' '}
              {lastSynced ? `Synced ${fmtRelative(lastSynced)}` : 'Loading…'}
            </small>
          </div>
        </div>

        <div className="topbar-right">
          <div className="seg">
            {[
              ['24h', '24H'],
              ['7d', '7D'],
              ['30d', '30D'],
              ['all', 'All'],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={range === val ? 'on' : ''}
                onClick={() => setRange(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <button type="button" className="btn" onClick={loadAllInsights} disabled={loadingData}>
            {loadingData ? 'Syncing…' : '↻ Refresh'}
          </button>

          <button type="button" className="btn" onClick={handleExportJson}>
            ↓ Export
          </button>

          <button type="button" className="btn danger" onClick={handleSignOut}>
            Sign Out
          </button>
        </div>
      </header>

      {dataError && <div className="err-banner">{dataError}</div>}

      {/* KPI Strip */}
      <section className="kpi-grid">
        <div className="kpi">
          <span>Profile Views</span>
          <strong>{analytics.profileViewCount.toLocaleString()}</strong>
          <small>Avg dwell: {fmtDuration(analytics.avgDwellSec)}</small>
        </div>
        <div className="kpi">
          <span>Likes &amp; Vibes</span>
          <strong>
            {filteredLikes.length.toLocaleString()} ❤️ · {filteredVibes.length.toLocaleString()} ✨
          </strong>
          <small>
            💙 {analytics.globalVibeCounts.heart} · ✨ {analytics.globalVibeCounts.sparkle} · 🚀{' '}
            {analytics.globalVibeCounts.rocket} · 🍜 {analytics.globalVibeCounts.noodle}
          </small>
        </div>
        <div className="kpi">
          <span>Nicknames &amp; Confessions</span>
          <strong>
            {filteredNicknames.length} 🏷️ · {confessions.length} 🎭
          </strong>
          <small>{submissions.length} published works</small>
        </div>
        <div className="kpi">
          <span>Active Students</span>
          <strong>
            {analytics.activeStudentCount} / {students.length}
          </strong>
          <small>
            {analytics.uniqueDeviceCount} devices · {analytics.totalEvents.toLocaleString()} events
          </small>
        </div>
      </section>

      {/* Navigation Tabs */}
      <nav className="tabs" role="tablist">
        {[
          ['overview', '📊 Overview & Trends'],
          ['profiles', `🔥 Top Profiles (${students.length})`],
          ['likes_vibes', `❤️ Likes & Vibes (${filteredLikes.length + filteredVibes.length})`],
          ['nicknames', `🏷️ Nicknames Unmasked (${filteredNicknames.length})`],
          ['pairs', `👀 Who Watched Whom (${analytics.watchPairs.length})`],
          ['confessions', `🎭 Confessions Unmasked (${confessions.length})`],
          ['content', '🔍 Searches & Security'],
          ['stream', `⚡ Raw Stream (${analytics.totalEvents})`],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'on' : ''}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid-2">
          <div className="panel">
            <div className="panel-head">
              <h3>Peak Activity Hours (24h Clock)</h3>
              <span className="hint">When Navodayans browse most</span>
            </div>
            <div className="bar-chart">
              {analytics.hourly.map((h) => (
                <div className="bar-col" key={h.hour} title={`${h.hour}:00 — ${h.count} events`}>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ height: `${Math.max(4, Math.round((h.count / maxHourly) * 100))}%` }}
                    />
                  </div>
                  <span>{h.hour % 3 === 0 ? `${h.hour}h` : ''}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>Daily Activity (Last 14 Active Days)</h3>
              <span className="hint">Total events per day</span>
            </div>
            {analytics.daily.length === 0 ? (
              <p className="empty">No daily data in this range yet.</p>
            ) : (
              <div className="bar-chart">
                {analytics.daily.map((d) => (
                  <div className="bar-col" key={d.date} title={`${d.date}: ${d.count} events`}>
                    <div className="bar-track">
                      <div
                        className="bar-fill alt"
                        style={{ height: `${Math.max(6, Math.round((d.count / maxDaily) * 100))}%` }}
                      />
                    </div>
                    <span>{d.date.slice(5)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>Most Active Classmates</h3>
              <span className="hint">Ranked by profiles visited</span>
            </div>
            <div className="list">
              {analytics.mostActiveStudents.slice(0, 10).map((u, idx) => (
                <div
                  className="list-row clickable"
                  key={u.viewer.id}
                  onClick={() => u.viewer.student && setSelectedStudentId(u.viewer.student.id)}
                >
                  <span className="rank">#{idx + 1}</span>
                  <Avatar student={u.viewer.student} />
                  <div className="grow">
                    <strong>{u.viewer.name}</strong>
                    <small>
                      {u.profilesViewed} views ({u.uniqueProfileCount} unique) · Dwell{' '}
                      {fmtDuration(u.dwellSec)}
                    </small>
                  </div>
                  <span className="pill">{u.totalEvents} events</span>
                </div>
              ))}
              {analytics.mostActiveStudents.length === 0 && (
                <p className="empty">No logged-in activity yet.</p>
              )}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>Traffic Sources, Devices &amp; Themes</h3>
              <span className="hint">How profiles are discovered</span>
            </div>

            <div className="mini-kpis">
              <div className="mk">
                <small>Mobile</small>
                <b>{analytics.deviceCounts.mobile}</b>
              </div>
              <div className="mk">
                <small>Desktop</small>
                <b>{analytics.deviceCounts.desktop}</b>
              </div>
              <div className="mk">
                <small>Dark Mode</small>
                <b>{analytics.themeCounts.dark}</b>
              </div>
              <div className="mk">
                <small>Light Mode</small>
                <b>{analytics.themeCounts.light}</b>
              </div>
            </div>

            <div className="list" style={{ marginTop: 14 }}>
              {analytics.topSources.map((s) => (
                <div className="list-row" key={s.source}>
                  <code className="code-tag">{s.source}</code>
                  <div className="prog-wrap">
                    <div
                      className="prog-fill"
                      style={{
                        width: `${Math.max(
                          6,
                          Math.round((s.count / Math.max(1, analytics.profileViewCount)) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                  <strong>{s.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TOP PROFILES LEADERBOARD */}
      {tab === 'profiles' && (
        <div className="panel">
          <div className="toolbar">
            <input
              type="search"
              className="input"
              placeholder="Search student by name, roll, house…"
              value={profileSearch}
              onChange={(e) => setProfileSearch(e.target.value)}
            />
            <div className="seg">
              {['All', 'Aravali', 'Nilgiri', 'Shivalik', 'Udaygiri'].map((h) => (
                <button
                  key={h}
                  type="button"
                  className={houseFilter === h ? 'on' : ''}
                  onClick={() => setHouseFilter(h)}
                >
                  {h}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Student</th>
                  <th>Views</th>
                  <th>Unique</th>
                  <th>Likes ❤️</th>
                  <th>Vibes ✨</th>
                  <th>Nicknames</th>
                  <th>Avg Dwell</th>
                  <th>Top Admirer</th>
                </tr>
              </thead>
              <tbody>
                {visibleProfiles.map((row, idx) => (
                  <tr
                    key={row.student.id}
                    className="clickable"
                    onClick={() => setSelectedStudentId(row.student.id)}
                  >
                    <td>{idx + 1}</td>
                    <td>
                      <div className="cell-user">
                        <Avatar student={row.student} />
                        <div>
                          <strong>{row.student.name}</strong>
                          <small>
                            {row.student.house || '—'} · XII {row.student.section || ''}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <strong className="num-hi">{row.totalViews}</strong>
                    </td>
                    <td>{row.uniqueViewerCount}</td>
                    <td>
                      <strong className="num-heart">{row.likesCount}</strong>
                    </td>
                    <td
                      title={`💙 ${row.vibeCounts.heart} · ✨ ${row.vibeCounts.sparkle} · 🚀 ${row.vibeCounts.rocket} · 🍜 ${row.vibeCounts.noodle}`}
                    >
                      <strong>{row.totalVibesCount}</strong>{' '}
                      <small>
                        (💙{row.vibeCounts.heart} ✨{row.vibeCounts.sparkle} 🚀{row.vibeCounts.rocket} 🍜{row.vibeCounts.noodle})
                      </small>
                    </td>
                    <td>{row.nicknamesCount}</td>
                    <td>{fmtDuration(row.avgDwellSec)}</td>
                    <td>
                      {row.topAdmirer ? (
                        <span className="pill">
                          {row.topAdmirer.viewer.name} ({row.topAdmirer.count}×)
                        </span>
                      ) : (
                        <small>—</small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: LIKES & VIBES (WHO LIKED WHOM & WHO SENT WHICH VIBES) */}
      {tab === 'likes_vibes' && (
        <div className="panel">
          <div className="panel-head">
            <h3>Profile Likes &amp; Yearbook Vibes</h3>
            <div className="seg">
              <button
                type="button"
                className={lvSubTab === 'likes' ? 'on' : ''}
                onClick={() => setLvSubTab('likes')}
              >
                ❤️ Who Liked Whom ({filteredLikes.length})
              </button>
              <button
                type="button"
                className={lvSubTab === 'vibes' ? 'on' : ''}
                onClick={() => setLvSubTab('vibes')}
              >
                ✨ Vibes Sent ({filteredVibes.length})
              </button>
            </div>
          </div>

          {lvSubTab === 'likes' ? (
            <>
              <div className="toolbar">
                <select
                  className="input"
                  value={likeActorFilter}
                  onChange={(e) => setLikeActorFilter(e.target.value)}
                >
                  <option value="all">All Likers (Who liked)</option>
                  {students.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      Liker: {s.name}
                    </option>
                  ))}
                </select>

                <select
                  className="input"
                  value={likeTargetFilter}
                  onChange={(e) => setLikeTargetFilter(e.target.value)}
                >
                  <option value="all">All Liked Profiles (Whose profile)</option>
                  {students.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      Profile: {s.name}
                    </option>
                  ))}
                </select>

                <label className="chk">
                  <input
                    type="checkbox"
                    checked={mutualLikesOnly}
                    onChange={(e) => setMutualLikesOnly(e.target.checked)}
                  />
                  Mutual Likes Only (A ❤️ B)
                </label>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Who Liked (Liker)</th>
                      <th></th>
                      <th>Liked Profile (Recipient)</th>
                      <th>Match</th>
                      <th>Liked At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleLikePairs.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <div
                            className={`cell-user ${item.liker ? 'clickable' : ''}`}
                            onClick={() => item.liker && setSelectedStudentId(item.liker.id)}
                          >
                            <Avatar student={item.liker} />
                            <div>
                              <strong>{item.likerName}</strong>
                              <small>{item.liker?.house || ''}</small>
                            </div>
                          </div>
                        </td>
                        <td className="arrow-cell">{item.isMutual ? '💞' : '❤️→'}</td>
                        <td>
                          <div
                            className={`cell-user ${item.target ? 'clickable' : ''}`}
                            onClick={() => item.target && setSelectedStudentId(item.target.id)}
                          >
                            <Avatar student={item.target} />
                            <div>
                              <strong>{item.targetName}</strong>
                              <small>{item.target?.house || ''}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          {item.isMutual ? (
                            <span className="tag-mutual">Mutual Like</span>
                          ) : (
                            <small>One-way</small>
                          )}
                        </td>
                        <td>
                          <small>
                            {fmtDateTime(item.createdAt)} ({fmtRelative(item.createdAt)})
                          </small>
                        </td>
                      </tr>
                    ))}
                    {visibleLikePairs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="empty">
                          No matching profile likes found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <div className="toolbar">
                <select
                  className="input"
                  value={vibeSenderFilter}
                  onChange={(e) => setVibeSenderFilter(e.target.value)}
                >
                  <option value="all">All Senders (Who sent vibes)</option>
                  <option value="guest">Guest / Not Logged In</option>
                  {students.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      Sender: {s.name}
                    </option>
                  ))}
                </select>

                <select
                  className="input"
                  value={vibeRecipientFilter}
                  onChange={(e) => setVibeRecipientFilter(e.target.value)}
                >
                  <option value="all">All Recipients (To whom)</option>
                  {students.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      Recipient: {s.name}
                    </option>
                  ))}
                </select>

                <div className="seg">
                  {[
                    ['all', 'All'],
                    ['heart', '💙'],
                    ['sparkle', '✨'],
                    ['rocket', '🚀'],
                    ['noodle', '🍜'],
                  ].map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      className={vibeTypeFilter === val ? 'on' : ''}
                      onClick={() => setVibeTypeFilter(val)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Sender (Who Sent)</th>
                      <th></th>
                      <th>Recipient (To Whom)</th>
                      <th>Vibes Breakdown</th>
                      <th>Total Sent</th>
                      <th>Last Sent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleVibePairs.map((item) => (
                      <tr key={item.key}>
                        <td>
                          <div
                            className={`cell-user ${item.sender ? 'clickable' : ''}`}
                            onClick={() => item.sender && setSelectedStudentId(item.sender.id)}
                          >
                            <Avatar student={item.sender} />
                            <div>
                              <strong>{item.senderName}</strong>
                              <small>{item.sender?.house || ''}</small>
                            </div>
                          </div>
                        </td>
                        <td className="arrow-cell">→</td>
                        <td>
                          <div
                            className={`cell-user ${item.target ? 'clickable' : ''}`}
                            onClick={() => item.target && setSelectedStudentId(item.target.id)}
                          >
                            <Avatar student={item.target} />
                            <div>
                              <strong>{item.targetName}</strong>
                              <small>{item.target?.house || ''}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="vibe-pills">
                            {Object.entries(VIBE_META).map(([k, meta]) => {
                              const cnt = item.counts[k] || 0;
                              if (cnt === 0) return null;
                              return (
                                <span key={k} className="vibe-chip" title={meta.label}>
                                  {meta.emoji} <b>{cnt}</b>
                                </span>
                              );
                            })}
                          </div>
                        </td>
                        <td>
                          <strong className="num-hi">{item.total}×</strong>
                        </td>
                        <td>
                          <small>{fmtDateTime(item.lastSentAt)}</small>
                        </td>
                      </tr>
                    ))}
                    {visibleVibePairs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="empty">
                          No matching vibes found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: NICKNAMES UNMASKED */}
      {tab === 'nicknames' && (
        <div className="panel">
          <div className="panel-head">
            <h3>Anonymous Nicknames — Sender Revealed</h3>
            <span className="hint">
              Senders are hidden on profile pages and visible only to you here
            </span>
          </div>

          <div className="toolbar">
            <input
              type="search"
              className="input"
              placeholder="Search nickname, recipient, or sender…"
              value={nickSearch}
              onChange={(e) => setNickSearch(e.target.value)}
            />
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nickname</th>
                  <th>Given To (Recipient)</th>
                  <th>Given By (Unmasked Author)</th>
                  <th>Posted At</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visibleNicknames.map((n) => (
                  <tr key={n.id}>
                    <td>
                      <span className="nick-pill">🏷️ {n.nickname}</span>
                    </td>
                    <td>
                      <div
                        className={`cell-user ${n.target ? 'clickable' : ''}`}
                        onClick={() => n.target && setSelectedStudentId(n.target.id)}
                      >
                        <Avatar student={n.target} />
                        <div>
                          <strong>{n.targetName}</strong>
                          <small>{n.target?.house || ''}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div
                        className={`cell-user ${n.author ? 'clickable' : ''}`}
                        onClick={() => n.author && setSelectedStudentId(n.author.id)}
                      >
                        <Avatar student={n.author} />
                        <div>
                          <strong>{n.authorName}</strong>
                          <small>{n.author?.house || ''}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <small>{fmtDateTime(n.created_at)}</small>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn danger small"
                        onClick={() => handleDeleteNickname(n.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
                {visibleNicknames.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty">
                      No nicknames found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: WHO WATCHED WHOM */}
      {tab === 'pairs' && (
        <div className="panel">
          <div className="toolbar">
            <select
              className="input"
              value={viewerFilter}
              onChange={(e) => setViewerFilter(e.target.value)}
            >
              <option value="all">All Viewers (Who watched)</option>
              {students.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  Viewer: {s.name}
                </option>
              ))}
            </select>

            <select
              className="input"
              value={targetFilter}
              onChange={(e) => setTargetFilter(e.target.value)}
            >
              <option value="all">All Target Profiles (Whose profile)</option>
              {students.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  Profile: {s.name}
                </option>
              ))}
            </select>

            <label className="chk">
              <input
                type="checkbox"
                checked={mutualOnly}
                onChange={(e) => setMutualOnly(e.target.checked)}
              />
              Mutual Views Only (A ↔ B)
            </label>

            <label className="chk" title="Links pre-login guest visits to the student who logged in on that same browser device">
              <input
                type="checkbox"
                checked={stitchDevices}
                onChange={(e) => setStitchDevices(e.target.checked)}
              />
              Stitch Guest Device IDs
            </label>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Viewer (Who Watched)</th>
                  <th></th>
                  <th>Target Profile (Whose Profile)</th>
                  <th>Visits</th>
                  <th>Dwell Time</th>
                  <th>Via</th>
                  <th>Last Seen</th>
                </tr>
              </thead>
              <tbody>
                {visiblePairs.map((p) => (
                  <tr key={p.key}>
                    <td>
                      <div
                        className={`cell-user ${p.viewer.student ? 'clickable' : ''}`}
                        onClick={() => p.viewer.student && setSelectedStudentId(p.viewer.student.id)}
                      >
                        <Avatar student={p.viewer.student} />
                        <div>
                          <strong>{p.viewer.name}</strong>
                          {p.stitchedAny && <span className="tag-stitch">device-linked</span>}
                        </div>
                      </div>
                    </td>
                    <td className="arrow-cell">{p.isMutual ? '↔️' : '→'}</td>
                    <td>
                      <div
                        className="cell-user clickable"
                        onClick={() => setSelectedStudentId(p.target.id)}
                      >
                        <Avatar student={p.target} />
                        <div>
                          <strong>{p.target.name}</strong>
                          <small>{p.target.house || ''}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <strong className="num-hi">{p.views}×</strong>
                      {p.isMutual && <span className="tag-mutual">Mutual</span>}
                    </td>
                    <td>{fmtDuration(p.dwellSec)}</td>
                    <td>
                      <small>{p.sourcesList.join(', ') || '—'}</small>
                    </td>
                    <td>
                      <small>{fmtDateTime(p.lastViewedAt)}</small>
                    </td>
                  </tr>
                ))}
                {visiblePairs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty">
                      No matching profile visits found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: CONFESSIONS UNMASKED */}
      {tab === 'confessions' && (
        <div className="panel">
          <div className="panel-head">
            <h3>Anonymous Confessions — Author Revealed</h3>
            <span className="hint">
              Authors are hidden on the public website and visible only here
            </span>
          </div>

          <div className="confess-admin-grid">
            {confessions.map((c) => {
              const author = studentMap.get(String(c.student_id));
              return (
                <article className="conf-card" key={c.id}>
                  <div className="conf-head">
                    <div
                      className={`cell-user ${author ? 'clickable' : ''}`}
                      onClick={() => author && setSelectedStudentId(author.id)}
                    >
                      <Avatar student={author} size={38} />
                      <div>
                        <strong>{author ? author.name : `Student ID #${c.student_id ?? 'Unknown'}`}</strong>
                        <small>
                          {author
                            ? `${author.house || '—'} · XII ${author.section || ''} · Roll ${
                                author.roll_no ?? '—'
                              }`
                            : 'Unlinked account'}{' '}
                          · {fmtDateTime(c.created_at)}
                        </small>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn danger small"
                      onClick={() => handleDeleteConfession(c.id)}
                    >
                      Delete
                    </button>
                  </div>

                  {c.title && <h4>{c.title}</h4>}
                  <p>{c.message}</p>
                </article>
              );
            })}
            {confessions.length === 0 && <p className="empty">No confessions posted yet.</p>}
          </div>
        </div>
      )}

      {/* TAB 7: SEARCHES, CONTENT & SECURITY */}
      {tab === 'content' && (
        <div className="grid-2">
          <div className="panel">
            <div className="panel-head">
              <h3>Top People Searches</h3>
              <span className="hint">What classmates typed in the search bar</span>
            </div>
            <div className="list">
              {analytics.topSearches.map((s) => (
                <div className="list-row" key={s.query}>
                  <div className="grow">
                    <strong>“{s.query}”</strong>
                    <small>
                      By {s.searchersList.slice(0, 3).join(', ')} · {s.lastResults} matches
                    </small>
                  </div>
                  <span className="pill">{s.count}×</span>
                </div>
              ))}
              {analytics.topSearches.length === 0 && <p className="empty">No searches logged yet.</p>}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>Most Opened Stories, Photos &amp; Art</h3>
              <span className="hint">{analytics.lockedAttemptCount} blocked guest clicks</span>
            </div>
            <div className="list">
              {analytics.topContent.map((c, idx) => (
                <div className="list-row" key={`${c.title}-${idx}`}>
                  <span className="code-tag">{c.type}</span>
                  <div className="grow">
                    <strong>{c.title}</strong>
                    <small>{c.author ? `By ${c.author.name}` : 'Editorial'}</small>
                  </div>
                  <span className="pill">{c.views} views</span>
                </div>
              ))}
              {analytics.topContent.length === 0 && (
                <p className="empty">No content reads logged yet.</p>
              )}
            </div>
          </div>

          <div className="panel span-2">
            <div className="panel-head">
              <h3>Login &amp; Security Audit Log</h3>
              <span className="hint">
                {analytics.loginSuccessCount} successful · {analytics.loginFailedCount} failed password
                attempts
              </span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Account</th>
                    <th>Device ID</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {[...analytics.loginsFailed, ...analytics.loginsSuccess]
                    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
                    .slice(0, 40)
                    .map((ev) => {
                      const isFail = ev.event_type === 'login_failed';
                      const sid = isFail ? ev.target_student_id : ev.viewer_id;
                      const st = studentMap.get(String(sid));
                      return (
                        <tr key={ev.id}>
                          <td>
                            <span className={isFail ? 'tag-fail' : 'tag-ok'}>
                              {isFail ? 'FAILED PASSWORD' : 'LOGIN OK'}
                            </span>
                          </td>
                          <td>
                            <strong>{st?.name || ev?.meta?.attempted_name || `ID #${sid}`}</strong>
                          </td>
                          <td>
                            <code className="code-tag">{ev?.meta?.device_id || '—'}</code>
                          </td>
                          <td>
                            <small>{fmtDateTime(ev.created_at)}</small>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: LIVE RAW EVENT STREAM */}
      {tab === 'stream' && (
        <div className="panel">
          <div className="toolbar">
            <select
              className="input"
              value={eventTypeFilter}
              onChange={(e) => setEventTypeFilter(e.target.value)}
            >
              <option value="all">All Event Types</option>
              {[
                'profile_view',
                'profile_dwell',
                'profile_like',
                'profile_unlike',
                'vibe_sent',
                'nickname_added',
                'login_success',
                'login_failed',
                'search_query',
                'confession_posted',
                'submission_published',
                'profile_updated',
                'story_read',
                'photo_view',
                'creative_read',
                'locked_content_attempt',
                'page_view',
                'session_start',
              ].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="list">
            {filteredEvents
              .filter((e) => eventTypeFilter === 'all' || e.event_type === eventTypeFilter)
              .slice(0, 120)
              .map((ev) => {
                const viewer = resolveViewer(ev);
                const target = ev.target_student_id
                  ? studentMap.get(String(ev.target_student_id))
                  : null;
                const open = expandedEventId === ev.id;
                return (
                  <div
                    className="stream-item clickable"
                    key={ev.id}
                    onClick={() => setExpandedEventId(open ? null : ev.id)}
                  >
                    <div className="stream-top">
                      <code className="code-tag">{ev.event_type}</code>
                      <strong>{viewer.name}</strong>
                      {target && (
                        <>
                          <span>→</span>
                          <strong>{target.name}</strong>
                        </>
                      )}
                      {ev?.meta?.duration_sec && (
                        <span className="pill">{fmtDuration(ev.meta.duration_sec)}</span>
                      )}
                      {ev?.meta?.vibe_key && (
                        <span className="pill">
                          {VIBE_META[ev.meta.vibe_key]?.emoji || ''} {ev.meta.vibe_key}
                        </span>
                      )}
                      {ev?.meta?.nickname && (
                        <span className="pill">🏷️ {ev.meta.nickname}</span>
                      )}
                      {ev?.meta?.query && <span className="pill">“{ev.meta.query}”</span>}
                      <small className="ml-auto">{fmtDateTime(ev.created_at)}</small>
                    </div>
                    {open && <pre className="json-box">{JSON.stringify(ev.meta, null, 2)}</pre>}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* STUDENT DOSSIER MODAL */}
      {selectedDossier && (
        <div className="modal-bg" onClick={() => setSelectedStudentId(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="cell-user">
                <Avatar student={selectedDossier.student} size={48} />
                <div>
                  <h2>{selectedDossier.student.name}</h2>
                  <small>
                    {selectedDossier.student.house || '—'} House · Class{' '}
                    {selectedDossier.student.class || '12'} ({selectedDossier.student.section || ''})
                    · Roll {selectedDossier.student.roll_no ?? '—'}
                  </small>
                </div>
              </div>
              <button type="button" className="btn" onClick={() => setSelectedStudentId(null)}>
                ✕
              </button>
            </div>

            <div className="mini-kpis-6" style={{ marginBottom: 16 }}>
              <div className="mk">
                <small>Profile Views</small>
                <b>{selectedDossier.totalViews}</b>
              </div>
              <div className="mk">
                <small>Unique Viewers</small>
                <b>{selectedDossier.uniqueViewerCount}</b>
              </div>
              <div className="mk">
                <small>Avg Dwell</small>
                <b>{fmtDuration(selectedDossier.avgDwellSec)}</b>
              </div>
              <div className="mk">
                <small>Likes ❤️</small>
                <b>{selectedDossier.likesCount}</b>
              </div>
              <div className="mk">
                <small>Vibes ✨</small>
                <b>{selectedDossier.totalVibesCount}</b>
              </div>
              <div className="mk">
                <small>Nicknames 🏷️</small>
                <b>{selectedDossier.nicknamesCount}</b>
              </div>
            </div>

            {/* Likes Received & Given */}
            <div className="grid-2" style={{ marginBottom: 16 }}>
              <div>
                <h4>Who Liked {selectedDossier.student.name.split(' ')[0]}’s Profile</h4>
                <div className="list">
                  {selectedDossier.likedBy.map((l) => (
                    <div className="list-row" key={l.id}>
                      <Avatar student={l.liker} size={28} />
                      <span className="grow">{l.likerName}</span>
                      {l.isMutual && <span className="tag-mutual">Mutual</span>}
                      <small>{fmtRelative(l.createdAt)}</small>
                    </div>
                  ))}
                  {selectedDossier.likedBy.length === 0 && <p className="empty">No likes yet.</p>}
                </div>
              </div>

              <div>
                <h4>Profiles {selectedDossier.student.name.split(' ')[0]} Liked</h4>
                <div className="list">
                  {selectedDossier.likedOthers.map((l) => (
                    <div className="list-row" key={l.id}>
                      <Avatar student={l.target} size={28} />
                      <span className="grow">{l.targetName}</span>
                      {l.isMutual && <span className="tag-mutual">Mutual</span>}
                      <small>{fmtRelative(l.createdAt)}</small>
                    </div>
                  ))}
                  {selectedDossier.likedOthers.length === 0 && (
                    <p className="empty">Has not liked any profiles yet.</p>
                  )}
                </div>
              </div>
            </div>

            {/* Vibes Received & Sent */}
            <div className="grid-2" style={{ marginBottom: 16 }}>
              <div>
                <h4>Vibes Received by {selectedDossier.student.name.split(' ')[0]}</h4>
                <div className="list">
                  {selectedDossier.vibesReceived.map((v) => (
                    <div className="list-row" key={v.key}>
                      <Avatar student={v.sender} size={28} />
                      <span className="grow">{v.senderName}</span>
                      <div className="vibe-pills">
                        {Object.entries(VIBE_META).map(([k, meta]) => {
                          const cnt = v.counts[k] || 0;
                          if (!cnt) return null;
                          return (
                            <span key={k} className="vibe-chip">
                              {meta.emoji} {cnt}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {selectedDossier.vibesReceived.length === 0 && (
                    <p className="empty">No vibes received yet.</p>
                  )}
                </div>
              </div>

              <div>
                <h4>Vibes {selectedDossier.student.name.split(' ')[0]} Sent</h4>
                <div className="list">
                  {selectedDossier.vibesSent.map((v) => (
                    <div className="list-row" key={v.key}>
                      <Avatar student={v.target} size={28} />
                      <span className="grow">{v.targetName}</span>
                      <div className="vibe-pills">
                        {Object.entries(VIBE_META).map(([k, meta]) => {
                          const cnt = v.counts[k] || 0;
                          if (!cnt) return null;
                          return (
                            <span key={k} className="vibe-chip">
                              {meta.emoji} {cnt}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {selectedDossier.vibesSent.length === 0 && (
                    <p className="empty">Has not sent any vibes yet.</p>
                  )}
                </div>
              </div>
            </div>

            {/* Nicknames Received & Given */}
            <div className="grid-2" style={{ marginBottom: 16 }}>
              <div>
                <h4>Nicknames Given to {selectedDossier.student.name.split(' ')[0]}</h4>
                <div className="list">
                  {selectedDossier.nicknamesReceived.map((n) => (
                    <div className="list-row" key={n.id}>
                      <span className="nick-pill">🏷️ {n.nickname}</span>
                      <span className="grow">
                        <small>by {n.authorName}</small>
                      </span>
                    </div>
                  ))}
                  {selectedDossier.nicknamesReceived.length === 0 && (
                    <p className="empty">No nicknames yet.</p>
                  )}
                </div>
              </div>

              <div>
                <h4>Nicknames {selectedDossier.student.name.split(' ')[0]} Gave</h4>
                <div className="list">
                  {selectedDossier.nicknamesGiven.map((n) => (
                    <div className="list-row" key={n.id}>
                      <span className="nick-pill">🏷️ {n.nickname}</span>
                      <span className="grow">
                        <small>to {n.targetName}</small>
                      </span>
                    </div>
                  ))}
                  {selectedDossier.nicknamesGiven.length === 0 && (
                    <p className="empty">Has not given any nicknames.</p>
                  )}
                </div>
              </div>
            </div>

            {/* Views Received & Watched */}
            <div className="grid-2">
              <div>
                <h4>Who Watched {selectedDossier.student.name.split(' ')[0]}’s Profile</h4>
                <div className="list">
                  {selectedDossier.admirers.map((a) => (
                    <div className="list-row" key={a.viewer.id}>
                      <Avatar student={a.viewer.student} size={28} />
                      <span className="grow">{a.viewer.name}</span>
                      <span className="pill">{a.count}×</span>
                    </div>
                  ))}
                  {selectedDossier.admirers.length === 0 && <p className="empty">No views yet.</p>}
                </div>
              </div>

              <div>
                <h4>Profiles {selectedDossier.student.name.split(' ')[0]} Watched</h4>
                <div className="list">
                  {selectedDossier.watchedOthers.map((w) => (
                    <div className="list-row" key={w.key}>
                      <Avatar student={w.target} size={28} />
                      <span className="grow">{w.target.name}</span>
                      <span className="pill">
                        {w.views}× · {fmtDuration(w.dwellSec)}
                      </span>
                    </div>
                  ))}
                  {selectedDossier.watchedOthers.length === 0 && (
                    <p className="empty">Has not viewed others yet.</p>
                  )}
                </div>
              </div>
            </div>

            {selectedDossier.studentConfessions.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h4>Anonymous Confessions Written by {selectedDossier.student.name}</h4>
                <div className="list">
                  {selectedDossier.studentConfessions.map((c) => (
                    <div className="conf-card" key={c.id}>
                      {c.title && <strong>{c.title}</strong>}
                      <p>{c.message}</p>
                      <small>{fmtDateTime(c.created_at)}</small>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
