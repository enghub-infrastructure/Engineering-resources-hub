import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import { apiMutation, apiRequest } from './api';

interface NotificationItem { id: string; kind: 'RESOURCE_REVIEW' | 'DELETION_REQUEST' | 'RESOURCE_REPORT'; title: string; detail: string; createdAt: string; href: string; }
interface GovernanceInbox { unreadCount: number; unreadCounts: { resources: number; deletionRequests: number; reports: number }; counts: { resources: number; deletionRequests: number; reports: number }; items: NotificationItem[]; }
const notificationType = (kind: NotificationItem['kind']) => kind === 'RESOURCE_REVIEW' ? 'Resource review' : kind === 'DELETION_REQUEST' ? 'Deletion request' : 'Reported resource';

export function PublicHeader() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDetailsElement>(null);
  const adminMenuRef = useRef<HTMLDetailsElement>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [moderatorGrantNotice, setModeratorGrantNotice] = useState<{ id: string; universityId: string | null } | null>(null);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isSuperAdmin = user?.roleAssignments.some((assignment) => assignment.role === 'SUPER_ADMIN') ?? false;
  const isUniversityAdmin = user?.roleAssignments.some((assignment) => assignment.role === 'UNIVERSITY_ADMIN') ?? false;
  const isModerator = user?.roleAssignments.some((assignment) => assignment.role === 'MODERATOR') ?? false;
  const academicAccessQuery = useQuery({
    queryKey: ['academic-management-access', user?.id],
    enabled: Boolean(user && !isSuperAdmin),
    staleTime: 60_000,
    queryFn: async () => (await apiRequest<unknown[]>('/academics/manage/structure')).data.length > 0,
  });
  const canManageAcademics = isSuperAdmin || academicAccessQuery.data === true;
  const canReviewResources = isSuperAdmin || isModerator;
  useEffect(() => {
    function closeDropdownsOutside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (adminMenuRef.current && !adminMenuRef.current.contains(target)) adminMenuRef.current.open = false;
      if (accountMenuRef.current && !accountMenuRef.current.contains(target)) accountMenuRef.current.open = false;
    }
    document.addEventListener('pointerdown', closeDropdownsOutside);
    return () => document.removeEventListener('pointerdown', closeDropdownsOutside);
  }, []);
  useEffect(() => {
    if (!user) { setModeratorGrantNotice(null); return; }
    const recentModeratorGrants = user.roleAssignments
      .filter((assignment) => assignment.role === 'MODERATOR' && Date.now() - new Date(assignment.createdAt).getTime() < 7 * 24 * 60 * 60 * 1000)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const unseenGrant = recentModeratorGrants.find((assignment) => localStorage.getItem(`enghub-moderator-grant-seen:${user.id}:${assignment.id}`) !== 'true');
    setModeratorGrantNotice(unseenGrant ? { id: unseenGrant.id, universityId: unseenGrant.universityId } : null);
  }, [user]);
  const inboxQuery = useQuery({
    queryKey: ['governance-inbox', user?.id],
    enabled: canReviewResources,
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      return (await apiRequest<GovernanceInbox>('/resources/governance/inbox')).data;
    },
  });
  const unreadCount = inboxQuery.data?.unreadCount ?? 0;
  const countLabel = unreadCount > 99 ? '99+' : String(unreadCount);
  const closeMenu = () => {
    setMenuOpen(false);
    if (accountMenuRef.current) accountMenuRef.current.open = false;
    if (adminMenuRef.current) adminMenuRef.current.open = false;
  };

  async function revealInbox() {
    if (inboxOpen) return;
    setInboxOpen(true);
    try {
      await apiMutation('/resources/governance/inbox/seen', { method: 'POST', body: '{}' }, queryClient, [['governance-inbox', user?.id]]);
    } catch { /* Keep the inbox open; the next poll will refresh its state. */ }
  }

  function dismissModeratorGrantNotice() {
    if (user && moderatorGrantNotice) localStorage.setItem(`enghub-moderator-grant-seen:${user.id}:${moderatorGrantNotice.id}`, 'true');
    setModeratorGrantNotice(null);
  }

  return (
    <>
      {moderatorGrantNotice && <aside className="moderator-grant-celebration" role="status" aria-live="polite"><span className="moderator-grant-confetti" aria-hidden="true">✦</span><span className="moderator-grant-emoji" aria-hidden="true">🎉</span><div><strong>You have been granted Moderator Access</strong><span>You can now help review resources{moderatorGrantNotice.universityId ? ' for your assigned university' : ''}.</span></div><button type="button" onClick={dismissModeratorGrantNotice} aria-label="Dismiss Moderator Access notification">×</button></aside>}
      <header className={`site-header${isSuperAdmin && location.pathname.startsWith('/app/admin/') ? ' site-header-admin' : ''}`}>
        <div className="header-inner">
          <Link className="brand" to="/" aria-label="Engineering Resources Hub home">
            <img className="brand-logo" src="/engineering-resources-hub-logo.png" alt="Engineering Resources Hub" width="1200" height="380" />
          </Link>
          <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="public-primary-nav" onClick={() => setMenuOpen(!menuOpen)}>
            <span className="sr-only">{menuOpen ? 'Close navigation' : 'Open navigation'}</span><span /><span />
          </button>
          <nav id="public-primary-nav" className={`primary-nav public-discovery-nav${menuOpen ? ' is-open' : ''}`} aria-label="Primary navigation">
            <Link to="/explore" onClick={closeMenu}>Explore</Link>
            <Link to="/universities" onClick={closeMenu}>Universities</Link>
            <Link to="/#about" onClick={closeMenu}>About</Link>
            {isSuperAdmin ? <details className="header-admin-tools" ref={adminMenuRef}>
              <summary aria-label="Open admin tools" title="Admin tools">
                <span>Admin tools</span>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
              </summary>
              <div className="header-account-dropdown">
                <Link to="/app/admin/resources" onClick={closeMenu}>Resource review</Link>
                <Link to="/app/governance/resources" onClick={closeMenu}>Resource governance</Link>
                <Link to="/app/admin/users" onClick={closeMenu}>Users &amp; roles</Link>
                <Link to="/app/admin/academics" onClick={closeMenu}>Academic catalogue</Link>
                <Link to="/app/moderation/queue" onClick={closeMenu}>Review queue</Link>
              </div>
            </details> : <>
              {isUniversityAdmin && <Link className="review-nav-link" to="/app/admin/resources" onClick={closeMenu}>Resource review</Link>}
              {isModerator && <Link to="/app/governance/resources" onClick={closeMenu}>Resource governance</Link>}
              {canManageAcademics && <Link to="/app/admin/academics" onClick={closeMenu}>Academic catalogue</Link>}
              {isModerator && <Link className="review-nav-link" to="/app/moderation/queue" onClick={closeMenu}>Review queue</Link>}
            </>}
            {user ? <>
              <Link to="/my-courses" onClick={closeMenu}>My courses</Link>
              <details className="header-account-menu" ref={accountMenuRef}>
                <summary aria-label={`Account menu for ${user.displayName}`} title="Account menu">
                  <span className="header-account-avatar" aria-hidden="true">{user.displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>
                </summary>
                <div className="header-account-dropdown">
                  <div className="header-account-identity"><strong>{user.displayName}</strong><span>{user.email}</span></div>
                  <Link to="/account" onClick={closeMenu}>My account</Link>
                </div>
              </details>
            </> : <Link to="/login" onClick={closeMenu}>Log in</Link>}
            <Link className="button button-small button-purple" to={user ? '/app/resources/new' : '/register'} onClick={closeMenu}>{user ? 'Contribute' : 'Sign up'}</Link>
          </nav>
        </div>
      </header>
      {canReviewResources && <div className="review-inbox" onMouseEnter={() => void revealInbox()} onMouseLeave={() => setInboxOpen(false)} onFocusCapture={() => void revealInbox()} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setInboxOpen(false); }}>
        <button className="review-inbox-trigger" type="button" aria-label={unreadCount ? `${unreadCount} unchecked governance notifications` : 'Governance notifications'} aria-expanded={inboxOpen}>
          <span className="review-pulse-rings" aria-hidden="true"><span /><span /></span>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none"><path d="M4 13h3l2.2-6 4.1 12 2.2-6H20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {unreadCount > 0 && <span className="review-inbox-count">{countLabel}</span>}
        </button>
        {inboxOpen && <section className="review-inbox-panel" aria-label="Governance notifications">
          <header><div><strong>Activity feed</strong><small>Pending governance work</small></div><span className="review-inbox-live"><i /> Live</span></header>
          <div className="review-inbox-summary"><span>{inboxQuery.data?.counts.resources ?? 0} resource reviews</span><span>{inboxQuery.data?.counts.deletionRequests ?? 0} deletion requests</span><span>{inboxQuery.data?.counts.reports ?? 0} reports</span></div>
          {inboxQuery.isPending ? <p className="review-inbox-empty">Loading notifications…</p> : inboxQuery.isError ? <p className="review-inbox-empty">Could not load notifications. They will retry automatically.</p> : inboxQuery.data?.items.length ? <ul>{inboxQuery.data.items.map((item) => <li key={`${item.kind}-${item.id}`}><Link to={item.href} onClick={() => setInboxOpen(false)}><small>{notificationType(item.kind)} · {new Date(item.createdAt).toLocaleString()}</small><strong>{item.title}</strong><span>{item.detail}</span></Link></li>)}</ul> : <p className="review-inbox-empty">You’re all caught up. No pending reviews, deletion requests, or reports.</p>}
        </section>}
      </div>}
    </>
  );
}
