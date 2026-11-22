import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { ConfirmHost, Spinner } from './components/ui';
import { api } from './lib/api';
import { useMe } from './lib/queries';
import { ChangePasswordPage, LoginPage, SetupPage } from './pages/AuthPages';
import { DepartmentPage } from './pages/DepartmentPage';
import { EventPage } from './pages/EventPage';
import { EventsPage } from './pages/EventsPage';
import { HomePage } from './pages/HomePage';
import { InboxPage } from './pages/InboxPage';
import { MembersPage } from './pages/MembersPage';
import { SettingsPage } from './pages/SettingsPage';
import { PlaybookPage } from './pages/PlaybookPage';
import { SponsorsDirectoryPage } from './pages/SponsorsDirectoryPage';

export function App() {
  const qc = useQueryClient();
  const setup = useQuery({ queryKey: ['setup'], queryFn: () => api.get<{ needsSetup: boolean; domain: string; googleClientId: string | null }>('/setup'), staleTime: Infinity });
  const me = useMe();

  useEffect(() => {
    const h = () => qc.invalidateQueries({ queryKey: ['users', 'me'] });
    window.addEventListener('hub:unauthorized', h);
    return () => window.removeEventListener('hub:unauthorized', h);
  }, [qc]);

  if (setup.isLoading || me.isLoading) return <Spinner center />;
  if (setup.data?.needsSetup) return <SetupPage domain={setup.data.domain} />;
  if (!me.data) return <LoginPage domain={setup.data?.domain ?? ''} googleClientId={setup.data?.googleClientId ?? null} />;
  if (me.data.user.mustChangePassword) return <ChangePasswordPage forced />;

  return (
    <>
      <Shell user={me.data.user}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/events/:eventId/:tab?" element={<EventPage />} />
          <Route path="/departments/:deptId" element={<DepartmentPage />} />
          <Route path="/sponsors" element={<SponsorsDirectoryPage />} />
          <Route path="/members" element={<MembersPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/playbook" element={<PlaybookPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
      <ConfirmHost />
    </>
  );
}
