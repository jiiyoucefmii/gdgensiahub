import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CLUB, DEPARTMENTS, deptById } from '../../shared/constants';
import type { SearchResult, User } from '../../shared/types';
import { TaskDrawer } from '../features/tasks/TaskDrawer';
import { NewEventDialog } from '../features/events/NewEventDialog';
import { api } from '../lib/api';
import { useEvents, useNotifications } from '../lib/queries';
import { connectRealtime } from '../lib/realtime';
import { canLead, isLead } from '../lib/session';
import { dismissToast, useToasts } from '../lib/toast';
import { GdgLogo } from './pickers';
import { Avatar, cssVar, Dialog, Icon, IconButton, InfinityAura, MenuItem, Popover, useAnchor } from './ui';

export function Shell({ user, children }: { user: User; children: ReactNode }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [navOpen, setNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newEvent, setNewEvent] = useState(false);
  const { data: events = [] } = useEvents();
  const { data: inbox } = useNotifications();
  const account = useAnchor();

  useEffect(() => connectRealtime(qc, navigate), [qc, navigate]);
  useEffect(() => setNavOpen(false), [location.pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const taskId = Number(params.get('task')) || null;
  const closeTask = () => {
    const p = new URLSearchParams(params);
    p.delete('task');
    setParams(p, { replace: true });
  };

  const signOut = async () => {
    await api.post('/auth/logout');
    window.location.href = '/';
  };

  const flush = /^\/events\/\d+\/brainstorm/.test(location.pathname);
  const myDept = deptById(user.department);
  const lead = isLead(user);

  return (
    <div className="app">
      <header className="topbar">
        <IconButton icon="menu" label="Menu" className="nav-toggle" onClick={() => setNavOpen((o) => !o)} />
        <Link to="/" className="brand">
          <GdgLogo size={40} />
          <span className="wordmark">
            <b>Google Developer Groups</b>
            <span>On Campus · {CLUB.school}</span>
          </span>
        </Link>
        <div className="search-wrap">
          <button className="search-box" onClick={() => setSearchOpen(true)}>
            <Icon name="search" />
            <span className="grow faint">Search<span className="hide-sm"> tasks, events, sponsors, assets…</span></span>
            <span className="kbd hide-sm">Ctrl K</span>
          </button>
        </div>
        <div className="grow" />
        <IconButton icon="notifications" label="Inbox" badge={inbox?.unread} onClick={() => navigate('/inbox')} />
        <button className="icon-btn" onClick={account.open} aria-label="Account" title={user.name}>
          <Avatar user={user} size={32} />
        </button>
        {account.anchor && (
          <Popover anchor={account.anchor} onClose={account.close} width={300} align="end">
            <div className="col" style={{ alignItems: 'center', padding: '12px 16px 16px', gap: 6 }}>
              <Avatar user={user} size={64} />
              <h3 style={{ fontWeight: 400 }}>{user.name}</h3>
              <span className="muted small">{user.email}</span>
              {user.infiniteAura && <InfinityAura size={30} />}
              <span className="tag" style={cssVar('--c', myDept?.color ?? '#5F6368')}>
                {user.role === 'admin' ? 'Super admin' : user.role === 'manager' ? `${myDept?.name} manager` : myDept?.name}
              </span>
            </div>
            <div className="menu-sep" />
            <MenuItem icon="manage_accounts" onClick={() => (account.close(), navigate('/settings'))}>
              Profile & password
            </MenuItem>
            <MenuItem icon="logout" onClick={signOut}>
              Sign out
            </MenuItem>
          </Popover>
        )}
      </header>

      {navOpen && <div className="sheet-scrim" style={{ zIndex: 94 }} onClick={() => setNavOpen(false)} />}
      <nav className={`nav ${navOpen ? 'open' : ''}`}>
        {canLead(user) && (
          <button className="btn fab" onClick={() => setNewEvent(true)}>
            <Icon name="add" />
            New event
          </button>
        )}
        <NavLink to="/" end className="nav-item">
          <Icon name="home" />
          My work
        </NavLink>
        <NavLink to="/inbox" className="nav-item">
          <Icon name="inbox" />
          Inbox
          {!!inbox?.unread && <span className="count">{inbox.unread}</span>}
        </NavLink>
        {lead && (
          <NavLink to="/events" end className="nav-item">
            <Icon name="calendar_month" />
            All events
          </NavLink>
        )}

        {events.length > 0 && <div className="nav-section">Events</div>}
        {events.map((ev) => (
          <NavLink key={ev.id} to={`/events/${ev.id}`} className="nav-item sub">
            <span className="dot-c" style={cssVar('--c', ev.color)} />
            <span className="ellipsis">{ev.name}</span>
          </NavLink>
        ))}

        {lead ? (
          <>
            <div className="nav-section">Departments</div>
            {DEPARTMENTS.map((d) => (
              <NavLink key={d.id} to={`/departments/${d.id}`} className="nav-item sub">
                <span className="dept-icon" style={cssVar('--c', d.color)}>
                  <Icon name={d.icon} />
                </span>
                <span className="ellipsis">{d.name}</span>
                {user.department === d.id && <span className="count faint">You</span>}
              </NavLink>
            ))}
          </>
        ) : (
          myDept && (
            <>
              <div className="nav-section">My team</div>
              <NavLink to={`/departments/${myDept.id}`} className="nav-item sub">
                <span className="dept-icon" style={cssVar('--c', myDept.color)}>
                  <Icon name={myDept.icon} />
                </span>
                <span className="ellipsis">{myDept.name}</span>
              </NavLink>
            </>
          )
        )}

        <div className="nav-section">{lead ? 'Workspace' : 'More'}</div>
        {(lead || user.department === 'ext') && (
          <NavLink to="/sponsors" className="nav-item">
            <Icon name="handshake" />
            Sponsor directory
          </NavLink>
        )}
        {lead && (
          <NavLink to="/members" className="nav-item">
            <Icon name="group" />
            Members
          </NavLink>
        )}
        {user.role === 'admin' && (
          <NavLink to="/playbook" className="nav-item">
            <Icon name="menu_book" />
            Playbooks
          </NavLink>
        )}
        <NavLink to="/settings" className="nav-item">
          <Icon name="settings" />
          Settings
        </NavLink>
      </nav>

      <main className={`main ${flush ? 'flush' : ''}`}>{children}</main>

      {taskId && <TaskDrawer id={taskId} onClose={closeTask} />}
      {newEvent && <NewEventDialog onClose={() => setNewEvent(false)} />}
      {searchOpen && <SearchPalette onClose={() => setSearchOpen(false)} />}
      <Toasts />
    </div>
  );
}

function Toasts() {
  const toasts = useToasts();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          {t.icon === 'error' && <Icon name="error" style={{ color: '#F28B82' }} />}
          <span className="grow">{t.text}</span>
          {t.action && (
            <button
              className="link"
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <IconButton icon="close" label="Dismiss" size="sm" onClick={() => dismissToast(t.id)} />
        </div>
      ))}
    </div>
  );
}

const KIND_ICON: Record<SearchResult['kind'], string> = {
  task: 'task_alt',
  event: 'calendar_month',
  sponsor: 'handshake',
  asset: 'palette',
  member: 'person',
  content: 'photo_camera',
};

function SearchPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 150);
    return () => clearTimeout(t);
  }, [q]);
  const { data: results = [], isFetching } = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => api.get<SearchResult[]>(`/search?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2,
  });
  const go = (r: SearchResult) => {
    navigate(r.link);
    onClose();
  };
  return (
    <Dialog title="Search the workspace" icon="search" onClose={onClose}>
      <input
        ref={inputRef}
        className="input"
        autoFocus
        placeholder="Type at least 2 letters…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setCursor(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setCursor((c) => Math.min(c + 1, results.length - 1));
          if (e.key === 'ArrowUp') setCursor((c) => Math.max(c - 1, 0));
          if (e.key === 'Enter' && results[cursor]) go(results[cursor]);
        }}
      />
      <div className="palette-list" style={{ margin: '0 -24px 16px' }}>
        {debounced.length >= 2 && !isFetching && results.length === 0 && <p className="muted" style={{ padding: '8px 24px' }}>No results for “{debounced}”.</p>}
        {results.map((r, i) => (
          <button key={r.kind + r.id} className={`menu-item ${i === cursor ? 'focus' : ''}`} style={{ padding: '8px 24px' }} onClick={() => go(r)} onMouseEnter={() => setCursor(i)}>
            <Icon name={KIND_ICON[r.kind]} />
            <span className="col grow" style={{ gap: 0 }}>
              <span className="ellipsis">{r.title}</span>
              <span className="small faint ellipsis">{r.subtitle}</span>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
