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
  };

  // Fetch all tables (paginating user_activity past 1,000 rows if needed)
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

      // Fetch up to 10,000 activity rows in batches of 1,000
      let allActivity = [];
      let from = 0;
      const step = 1000;
      while (from < 10000) {
        const { data, error } = await supabase
          .from('user_activity')
          .select('*')
          .order('created_at', { ascending: false })
          .range(from, from + step - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;
        allActivity = allActivity.concat(data);
        if (data.length < step) break;
        from += step;
      }

      setEvents(allActivity);
      setLastSynced(new Date().toISOString());
    } catch (err) {
      console.error('Insights fetch error:', err);
      setDataError(
        err?.message ||
          'Failed to fetch analytics. Ensure Step 1 SQL grants SELECT to authenticated.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [session]);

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

  // Filter events by selected timeframe
  const filteredEvents = useMemo(() => {
    if (range === 'all') return events;
    const now = Date.now();
    const cutoffMs =
      range === '24h'
        ? 24 * 3600 * 1000
        : range === '7d'
          ? 7 * 24 * 3600 * 1000
          : 30 * 24 * 3600 * 1000;
    return events.filter((ev) => now - new Date(ev.created_at).getTime() <= cutoffMs);
  }, [events, range]);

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

  // Core computed analytics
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

    // 1. Per-profile stats (all students initialized even if 0 views)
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
      .sort((a, b) => b.totalViews - a.totalViews || b.totalDwellSec - a.totalDwellSec);

    // 2. Who watched whose profile (Viewer -> Target pairs)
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

    // 3. Most active viewers (who browses the site most)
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

    // 4. Hourly & Daily distributions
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

    // 5. Navigation sources, devices & themes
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

    // 6. Search queries aggregated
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

    // 7. Content engagement aggregated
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
      profileLeaderboard,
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
  }, [filteredEvents, students, studentMap, resolveViewer]);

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

  // Selected student dossier data
  const selectedDossier = useMemo(() => {
    if (!selectedStudentId) return null;
    const entry = analytics.profileLeaderboard.find(
      (p) => String(p.student.id) === String(selectedStudentId)
    );
    if (!entry) return null;
    const watchedOthers = analytics.watchPairs.filter(
      (p) => p.viewer.id === String(selectedStudentId)
    );
    const studentConfessions = confessions.filter(
      (c) => String(c.student_id) === String(selectedStudentId)
    );
    return { ...entry, watchedOthers, studentConfessions };
  }, [selectedStudentId, analytics, confessions]);

  const handleDeleteConfession = async (id) => {
    if (!window.confirm('Delete this confession permanently from Supabase?')) return;
    const { error } = await supabase.from('confessions').delete().eq('id', id);
    if (!error) {
      setConfessions((prev) => prev.filter((c) => c.id !== id));
    }
  };

  const handleExportJson = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      range,
      summary: {
        total_events: analytics.totalEvents,
        profile_views: analytics.profileViewCount,
        unique_devices: analytics.uniqueDeviceCount,
        active_students: analytics.activeStudentCount,
      },
      top_profiles: analytics.profileLeaderboard.map((p) => ({
        id: p.student.id,
        name: p.student.name,
        house: p.student.house,
        total_views: p.totalViews,
        unique_viewers: p.uniqueViewerCount,
        avg_dwell_sec: p.avgDwellSec,
        top_admirer: p.topAdmirer?.viewer?.name || null,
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
            profile stalker graphs, and unmasked confessions.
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
          <span>Active Students</span>
          <strong>
            {analytics.activeStudentCount} / {students.length}
          </strong>
          <small>{analytics.uniqueDeviceCount} unique devices</small>
        </div>
        <div className="kpi">
          <span>Total Events</span>
          <strong>{analytics.totalEvents.toLocaleString()}</strong>
          <small>{analytics.uniqueSessionCount} browser sessions</small>
        </div>
        <div className="kpi">
          <span>Confessions &amp; Works</span>
          <strong>
            {confessions.length} / {submissions.length}
          </strong>
          <small>{analytics.loginFailedCount} failed logins</small>
        </div>
      </section>

      {/* Navigation Tabs */}
      <nav className="tabs" role="tablist">
        {[
          ['overview', '📊 Overview & Trends'],
          ['profiles', `🔥 Top Profiles (${students.length})`],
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
                  <th>Total Views</th>
                  <th>Unique Viewers</th>
                  <th>Guest vs Member</th>
                  <th>Avg / Total Dwell</th>
                  <th>Top Admirer</th>
                  <th>Last Viewed</th>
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
                      <small>
                        {row.loggedInViews} member / {row.guestViews} guest
                      </small>
                    </td>
                    <td>
                      {fmtDuration(row.avgDwellSec)} / <small>{fmtDuration(row.totalDwellSec)}</small>
                    </td>
                    <td>
                      {row.topAdmirer ? (
                        <span className="pill">
                          {row.topAdmirer.viewer.name} ({row.topAdmirer.count}×)
                        </span>
                      ) : (
                        <small>—</small>
                      )}
                    </td>
                    <td>
                      <small>{fmtRelative(row.lastViewedAt)}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: WHO WATCHED WHOM */}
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

      {/* TAB 4: CONFESSIONS UNMASKED */}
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

      {/* TAB 5: SEARCHES, CONTENT & SECURITY */}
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

      {/* TAB 6: LIVE RAW EVENT STREAM */}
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

            <div className="mini-kpis" style={{ marginBottom: 16 }}>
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
                <small>Profiles Watched</small>
                <b>{selectedDossier.watchedOthers.length}</b>
              </div>
            </div>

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
