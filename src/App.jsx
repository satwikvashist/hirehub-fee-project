import React, { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import './style.css';

// =========================================
// 1. Data & Simple Validation
// =========================================
const STORAGE_KEY = 'hirehub-candidates-v1';

export const ROLES = [
    { id: '1', dept: 'Engineering', title: 'Full Stack Engineer', desc: 'Building real-time React interfaces and backend APIs.', tags: ['TypeScript', 'Node.js', 'SQL'], pay: '$95k - $130k' },
    { id: '2', dept: 'Design', title: 'Product & UI/UX Designer', desc: 'Crafting clean design systems and responsive user flows.', tags: ['Figma', 'UI Systems', 'Prototyping'], pay: '$85k - $115k' },
    { id: '3', dept: 'AI Systems', title: 'LLM / ML Systems Engineer', desc: 'Deploying fast inference services and RAG pipelines.', tags: ['Python', 'PyTorch', 'RAG'], pay: '$120k - $160k' }
];

const ROLE_TITLES = ROLES.map(r => r.title);
const DEPARTMENTS = ['All', 'Engineering', 'Design', 'AI Systems'];
const EMPTY_DRAFT = { fullName: '', email: '', appliedRole: '', experienceYears: '', portfolioLink: '', pitch: '' };

export function isHttpUrl(val) {
    try {
        const u = new URL(val);
        return /^https?:$/.test(u.protocol) && !!u.hostname;
    } catch {
        return false;
    }
}

export function isEmail(val) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
}

export function validateApp(v) {
    const err = {};
    if (v.fullName.trim().length < 2) err.fullName = 'Enter at least 2 characters for your name.';
    if (!isEmail(v.email.trim())) err.email = 'Enter a valid email address.';
    if (!ROLE_TITLES.includes(v.appliedRole)) err.appliedRole = 'Select an available opening.';
    const exp = String(v.experienceYears).trim();
    if (!/^\d+$/.test(exp) || Number(exp) < 0 || Number(exp) > 30) err.experienceYears = 'Enter whole years between 0 and 30.';
    if (!isHttpUrl(v.portfolioLink.trim())) err.portfolioLink = 'Enter a full http:// or https:// portfolio URL.';
    return err;
}

// =========================================
// 2. Zustand Global Store (MySQL API + sessionStorage fallback)
// =========================================
const API_URL = 'http://localhost:3001/api/applications';

export const useCandidateStore = create((set, get) => ({
    candidates: [],
    saving: false,
    error: '',
    dbConnected: false,

    async loadCandidates() {
        try {
            const res = await fetch(API_URL);
            if (!res.ok) throw new Error('API error');
            const rows = await res.json();
            set({ candidates: rows, dbConnected: true, error: '' });
        } catch {
            try {
                const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
                set({ candidates: Array.isArray(saved) ? saved : [], dbConnected: false });
            } catch {
                set({ candidates: [], dbConnected: false });
            }
        }
    },

    async addCandidate(candidate) {
        set({ saving: true, error: '' });
        try {
            const res = await fetch(API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(candidate)
            });
            const data = await res.json();
            if (!res.ok) {
                set({ error: data.error || 'Could not save application.', saving: false });
                return null;
            }
            set({ candidates: [data, ...get().candidates], dbConnected: true, saving: false });
            return data;
        } catch {
            const localItem = { ...candidate, status: 'Applied' };
            const next = [localItem, ...get().candidates];
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            set({ candidates: next, dbConnected: false, saving: false });
            return localItem;
        }
    },

    async toggleStatus(id) {
        if (get().dbConnected) {
            try {
                const res = await fetch(`${API_URL}/${id}`, { method: 'PATCH' });
                if (!res.ok) throw new Error('Could not update status.');
                const updated = await res.json();
                set({ candidates: get().candidates.map(c => (c.id === id ? { ...c, status: updated.status } : c)) });
                return;
            } catch (err) {
                set({ error: err.message });
                return;
            }
        }
        const next = get().candidates.map(c =>
            c.id === id ? { ...c, status: c.status === 'Shortlisted' ? 'Applied' : 'Shortlisted' } : c
        );
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        set({ candidates: next });
    },

    async removeCandidate(id) {
        if (get().dbConnected) {
            try {
                const res = await fetch(`${API_URL}/${id}`, { method: 'DELETE' });
                if (!res.ok) throw new Error('Could not delete application.');
                set({ candidates: get().candidates.filter(c => c.id !== id) });
                return;
            } catch (err) {
                set({ error: err.message });
                return;
            }
        }
        const next = get().candidates.filter(c => c.id !== id);
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        set({ candidates: next });
    }
}));

// =========================================
// 3. Context API (Form Draft & Login Auth)
// =========================================
const AppContext = createContext(null);

export function AppProviders({ children }) {
    const [draft, setDraft] = useState(EMPTY_DRAFT);
    const [errors, setErrors] = useState({});
    const [modalCandidate, setModalCandidate] = useState(null);
    const [auth, setAuth] = useState(null); // null | { role: 'candidate', email } | { role: 'admin' }
    const applyRef = useRef(null);

    const selectRole = title => {
        setDraft(d => ({ ...d, appliedRole: title }));
        setErrors(e => ({ ...e, appliedRole: '' }));
        applyRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    const prefillFromGitHub = gh => {
        setDraft(d => ({
            ...d,
            fullName: gh.name || d.fullName,
            portfolioLink: gh.htmlUrl || d.portfolioLink,
            pitch: d.pitch || `${gh.bio} (${gh.publicRepos} public GitHub repos)`
        }));
        setErrors(e => ({ ...e, fullName: '', portfolioLink: '' }));
    };

    return (
        <AppContext.Provider
            value={{
                draft, setDraft, errors, setErrors, modalCandidate, setModalCandidate,
                auth, setAuth, applyRef, selectRole, prefillFromGitHub,
                logout: () => setAuth(null),
                resetDraft: () => { setDraft(EMPTY_DRAFT); setErrors({}); }
            }}
        >
            {children}
        </AppContext.Provider>
    );
}

// =========================================
// 4. Memoized Cards & GitHub REST API Lookup
// =========================================
const RoleCard = memo(function RoleCard({ role, isSelected, onSelect }) {
    return (
        <article className={isSelected ? 'role-card glass-panel role-card-selected' : 'role-card glass-panel'}>
            <div className="role-top">
                <span className="dept-badge">{role.dept}</span>
                <span className="role-comp">{role.pay}</span>
            </div>
            <h3>{role.title}</h3>
            <p className="role-desc">{role.desc}</p>
            <div className="role-tags">{role.tags.map(t => <span key={t}>{t}</span>)}</div>
            <button type="button" className={isSelected ? 'btn-outline active' : 'btn-outline'} onClick={() => onSelect(role.title)}>
                {isSelected ? 'Selected' : 'Select Role'}
            </button>
        </article>
    );
});

const CandidateCard = memo(function CandidateCard({ candidate, isAdmin, onToggle, onRemove }) {
    const shortlisted = candidate.status === 'Shortlisted';
    return (
        <article className="candidate-card glass-panel">
            <div className="candidate-header">
                <h4>{candidate.name}</h4>
                <span className={shortlisted ? 'status-badge shortlisted' : 'status-badge'}>{candidate.status}</span>
            </div>
            <div className="candidate-role">{candidate.role} ({candidate.experience} yrs)</div>
            <div className="candidate-email">{candidate.email}</div>
            {candidate.pitch && <p className="candidate-pitch">{candidate.pitch}</p>}
            <div className="candidate-actions">
                <a href={candidate.portfolio} target="_blank" rel="noopener noreferrer" className="github-handle">Portfolio ↗</a>
                {isAdmin && (
                    <div className="role-actions-group">
                        <button type="button" className="btn-outline" onClick={() => onToggle(candidate.id)}>
                            {shortlisted ? 'Unshortlist' : 'Shortlist'}
                        </button>
                        <button type="button" className="btn-outline btn-danger" onClick={() => onRemove(candidate.id)}>
                            Remove
                        </button>
                    </div>
                )}
            </div>
        </article>
    );
});

export function GitHubLookup() {
    const { prefillFromGitHub } = useContext(AppContext);
    const [username, setUsername] = useState('');
    const [status, setStatus] = useState('empty'); // empty | loading | success | error
    const [ghUser, setGhUser] = useState(null);
    const [error, setError] = useState('');
    const [retryTick, setRetryTick] = useState(0);

    useEffect(() => {
        const clean = username.trim();
        if (!clean) { setStatus('empty'); setGhUser(null); return undefined; }

        const controller = new AbortController();
        setStatus('loading');
        setError('');

        const timer = setTimeout(async () => {
            try {
                const res = await fetch(`https://api.github.com/users/${encodeURIComponent(clean)}`, { signal: controller.signal });
                if (!res.ok) throw new Error(res.status === 404 ? `No GitHub user found for "${clean}".` : 'Could not fetch GitHub profile.');
                const data = await res.json();
                setGhUser({
                    login: data.login,
                    name: data.name || data.login,
                    avatarUrl: data.avatar_url,
                    bio: data.bio || 'No public bio provided.',
                    htmlUrl: data.html_url,
                    publicRepos: data.public_repos ?? 0
                });
                setStatus('success');
            } catch (err) {
                if (err.name === 'AbortError') return;
                setError(err.message);
                setStatus('error');
            }
        }, 400);

        return () => { clearTimeout(timer); controller.abort(); };
    }, [username, retryTick]);

    return (
        <div className="glass-panel card-pad">
            <span className="sub-heading">GitHub REST API</span>
            <h3>Import Portfolio from GitHub</h3>
            <div className="github-row">
                <input type="search" className="inline-input" aria-label="GitHub username" placeholder="Enter GitHub username (e.g. octocat)" value={username} onChange={e => setUsername(e.target.value)} />
                {username && <button type="button" className="btn btn-glass" onClick={() => setUsername('')}>Clear</button>}
            </div>

            {status === 'empty' && <div className="state-box">Type a GitHub username to auto-fill your name, bio, and link.</div>}
            {status === 'loading' && <div className="state-box" role="status">Fetching GitHub profile…</div>}
            {status === 'error' && (
                <div className="state-box error-box" role="alert">
                    <span>{error}</span>
                    <button type="button" className="btn btn-glass" onClick={() => setRetryTick(c => c + 1)}>Retry</button>
                </div>
            )}
            {status === 'success' && ghUser && (
                <div className="github-card">
                    <div className="github-top">
                        <img src={ghUser.avatarUrl} alt={ghUser.name} className="github-avatar" />
                        <div>
                            <h4>{ghUser.name}</h4>
                            <a href={ghUser.htmlUrl} target="_blank" rel="noopener noreferrer" className="github-handle">@{ghUser.login} · {ghUser.publicRepos} repos</a>
                        </div>
                    </div>
                    <p className="role-desc" style={{ marginBottom: '0.9rem' }}>{ghUser.bio}</p>
                    <button type="button" className="btn btn-primary" onClick={() => prefillFromGitHub(ghUser)}>Auto-fill Application</button>
                </div>
            )}
        </div>
    );
}

// =========================================
// 5. Pages: HomePage & ApplicationsPage
// =========================================
export function ApplicationForm() {
    const { draft, setDraft, errors, setErrors, applyRef, setModalCandidate, resetDraft } = useContext(AppContext);
    const { saving, error: storeError, addCandidate } = useCandidateStore();

    const update = (field, val) => {
        setDraft(d => ({ ...d, [field]: val }));
        if (errors[field]) setErrors(e => ({ ...e, [field]: '' }));
    };

    async function handleSubmit(e) {
        e.preventDefault();
        if (saving) return;
        const nextErr = validateApp(draft);
        setErrors(nextErr);
        if (Object.keys(nextErr).length > 0) return;

        const candidate = {
            id: String(Date.now()),
            name: draft.fullName.trim(),
            email: draft.email.trim(),
            role: draft.appliedRole,
            experience: Number(draft.experienceYears),
            portfolio: draft.portfolioLink.trim(),
            pitch: draft.pitch.trim()
        };
        const saved = await addCandidate(candidate);
        if (saved) {
            setModalCandidate(saved);
            resetDraft();
        }
    }

    return (
        <section className="section-pad" id="apply" ref={applyRef}>
            <div className="container form-wrapper">
                <GitHubLookup />
                <div className="glass-panel card-pad">
                    <span className="sub-heading">Intake Portal</span>
                    <h2>Submit Application</h2>
                    <form onSubmit={handleSubmit} noValidate style={{ marginTop: '1rem' }}>
                        {storeError && <p className="field-error" role="alert" style={{ marginBottom: '0.8rem' }}>{storeError}</p>}
                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="fullName">Full Name *</label>
                                <input id="fullName" placeholder="e.g. Elena Rostova" value={draft.fullName} onChange={e => update('fullName', e.target.value)} />
                                {errors.fullName && <small className="field-error">{errors.fullName}</small>}
                            </div>
                            <div className="form-group">
                                <label htmlFor="email">Work Email *</label>
                                <input id="email" type="email" placeholder="elena@domain.io" value={draft.email} onChange={e => update('email', e.target.value)} />
                                {errors.email && <small className="field-error">{errors.email}</small>}
                            </div>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="appliedRole">Selected Opening *</label>
                                <select id="appliedRole" value={draft.appliedRole} onChange={e => update('appliedRole', e.target.value)}>
                                    <option value="" disabled>Select an opening</option>
                                    {ROLE_TITLES.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                                {errors.appliedRole && <small className="field-error">{errors.appliedRole}</small>}
                            </div>
                            <div className="form-group">
                                <label htmlFor="experienceYears">Experience Level *</label>
                                <input id="experienceYears" type="number" min={0} max={30} placeholder="Years (e.g. 3)" value={draft.experienceYears} onChange={e => update('experienceYears', e.target.value)} />
                                {errors.experienceYears && <small className="field-error">{errors.experienceYears}</small>}
                            </div>
                        </div>

                        <div className="form-group">
                            <label htmlFor="portfolioLink">External Portfolio URL *</label>
                            <input id="portfolioLink" type="url" placeholder="https://github.com/username" value={draft.portfolioLink} onChange={e => update('portfolioLink', e.target.value)} />
                            {errors.portfolioLink && <small className="field-error">{errors.portfolioLink}</small>}
                        </div>

                        <div className="form-group">
                            <label htmlFor="pitch">Key Achievements / Pitch</label>
                            <textarea id="pitch" rows={3} placeholder="Briefly highlight your projects..." value={draft.pitch} onChange={e => update('pitch', e.target.value)} />
                        </div>

                        <button type="submit" className="btn btn-primary btn-submit" disabled={saving}>
                            {saving ? 'Saving…' : 'Transmit Application'}
                        </button>
                    </form>
                </div>
            </div>
        </section>
    );
}

export function HomePage() {
    const { draft, applyRef, selectRole } = useContext(AppContext);
    const [dept, setDept] = useState('All');
    const visibleRoles = useMemo(() => (dept === 'All' ? ROLES : ROLES.filter(r => r.dept === dept)), [dept]);

    return (
        <>
            <section className="hero">
                <div className="container">
                    <span className="pill-badge">Season 2026 Cohort Hiring</span>
                    <h1>Crafting Tomorrow&apos;s <br /><span className="gradient-text">High-Impact Builders</span></h1>
                    <p>Explore open tech &amp; design roles, import your GitHub profile, and track your application.</p>
                    <button type="button" className="btn btn-primary" onClick={() => applyRef.current?.scrollIntoView({ behavior: 'smooth' })}>
                        Start Application
                    </button>
                </div>
            </section>

            <section className="section-pad">
                <div className="container">
                    <div className="section-header">
                        <span className="sub-heading">Live Openings</span>
                        <h2>Find Your Next Challenge</h2>
                    </div>
                    <div className="filter-pills">
                        {DEPARTMENTS.map(d => (
                            <button key={d} type="button" className={dept === d ? 'filter-pill active' : 'filter-pill'} onClick={() => setDept(d)}>{d}</button>
                        ))}
                    </div>
                    <div className="roles-grid">
                        {visibleRoles.map(role => <RoleCard key={role.id} role={role} isSelected={draft.appliedRole === role.title} onSelect={selectRole} />)}
                    </div>
                </div>
            </section>

            <ApplicationForm />
        </>
    );
}

export function ApplicationsPage() {
    const { auth, setAuth, logout } = useContext(AppContext);
    const { candidates, dbConnected, error: storeError, toggleStatus, removeCandidate } = useCandidateStore();

    const [loginRole, setLoginRole] = useState('candidate');
    const [email, setEmail] = useState('');
    const [adminUser, setAdminUser] = useState('');
    const [adminPass, setAdminPass] = useState('');
    const [loginError, setLoginError] = useState('');

    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState('All');
    const [sortBy, setSortBy] = useState('newest');

    useEffect(() => { window.scrollTo(0, 0); }, []);

    const isAdmin = auth?.role === 'admin';
    const scoped = useMemo(() => {
        if (!auth) return [];
        return isAdmin ? candidates : candidates.filter(c => c.email.toLowerCase() === auth.email);
    }, [auth, candidates, isAdmin]);

    const visible = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = scoped.filter(c => (roleFilter === 'All' || c.role === roleFilter) && (!q || `${c.name} ${c.email} ${c.role} ${c.pitch}`.toLowerCase().includes(q)));
        if (sortBy === 'exp-desc') return [...filtered].sort((a, b) => b.experience - a.experience);
        if (sortBy === 'exp-asc') return [...filtered].sort((a, b) => a.experience - b.experience);
        return filtered;
    }, [scoped, roleFilter, search, sortBy]);

    function handleLogin(e) {
        e.preventDefault();
        setLoginError('');
        if (loginRole === 'candidate') {
            if (!isEmail(email.trim())) return setLoginError('Enter a valid candidate email address.');
            setAuth({ role: 'candidate', email: email.trim().toLowerCase() });
        } else {
            if (adminUser.trim() !== 'admin' || adminPass !== 'admin123') return setLoginError('Invalid admin credentials. Demo: admin / admin123.');
            setAuth({ role: 'admin' });
        }
    }

    if (!auth) {
        return (
            <section className="applications-page">
                <div className="container">
                    <Link to="/" className="back-link">← Back to Job Portal</Link>
                    <div className="glass-panel card-pad login-card">
                        <span className="sub-heading">Applications Access</span>
                        <h2>Portal Sign In</h2>
                        <div className="role-switcher" role="tablist" style={{ marginTop: '1rem' }}>
                            <button type="button" role="tab" aria-selected={loginRole === 'candidate'} className={loginRole === 'candidate' ? 'role-tab active' : 'role-tab'} onClick={() => { setLoginRole('candidate'); setLoginError(''); }}>Candidate</button>
                            <button type="button" role="tab" aria-selected={loginRole === 'admin'} className={loginRole === 'admin' ? 'role-tab active' : 'role-tab'} onClick={() => { setLoginRole('admin'); setLoginError(''); }}>Admin</button>
                        </div>

                        <form onSubmit={handleLogin} noValidate>
                            {loginError && <p className="field-error" role="alert" style={{ marginBottom: '0.8rem' }}>{loginError}</p>}
                            {loginRole === 'candidate' ? (
                                <div className="form-group">
                                    <label htmlFor="login-email">Candidate Email *</label>
                                    <input id="login-email" type="email" placeholder="e.g. elena@domain.io" value={email} onChange={e => setEmail(e.target.value)} />
                                </div>
                            ) : (
                                <>
                                    <div className="form-group">
                                        <label htmlFor="admin-user">Admin Username *</label>
                                        <input id="admin-user" placeholder="admin" value={adminUser} onChange={e => setAdminUser(e.target.value)} />
                                    </div>
                                    <div className="form-group">
                                        <label htmlFor="admin-pass">Admin Passcode *</label>
                                        <input id="admin-pass" type="password" placeholder="admin123" value={adminPass} onChange={e => setAdminPass(e.target.value)} />
                                    </div>
                                    <p className="login-hint">Demo Admin: <strong>admin</strong> / <strong>admin123</strong></p>
                                </>
                            )}
                            <button type="submit" className="btn btn-primary btn-submit">
                                {loginRole === 'candidate' ? 'Continue as Candidate' : 'Sign In as Admin'}
                            </button>
                        </form>
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="applications-page">
            <div className="container">
                <div className="portal-topbar">
                    <div>
                        <Link to="/" className="back-link">← Back to Job Portal</Link>
                        <h2>{isAdmin ? 'All Submitted Applications' : 'My Applications'}</h2>
                    </div>
                    <div className="portal-session">
                        <span className="status-badge">{dbConnected ? 'MySQL Live' : 'Session Demo'}</span>
                        <span className="status-badge shortlisted">{isAdmin ? 'Admin' : auth.email}</span>
                        <button type="button" className="btn btn-glass" onClick={logout}>Logout</button>
                    </div>
                </div>
                {storeError && <p className="field-error" role="alert" style={{ marginBottom: '1rem' }}>{storeError}</p>}



                {scoped.length > 0 && (
                    <div className="pipeline-controls glass-panel">
                        <input type="search" className="inline-input" placeholder="Search name, email, or role…" value={search} onChange={e => setSearch(e.target.value)} />
                        <select className="inline-input" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
                            <option value="All">All Roles</option>
                            {ROLE_TITLES.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <select className="inline-input" value={sortBy} onChange={e => setSortBy(e.target.value)}>
                            <option value="newest">Newest First</option>
                            <option value="exp-desc">Most Experience</option>
                            <option value="exp-asc">Least Experience</option>
                        </select>
                    </div>
                )}

                <div className="pipeline-grid">
                    {visible.length === 0 ? (
                        <div className="empty-state glass-panel">
                            <p>{scoped.length === 0 ? 'No applications found yet.' : 'No applications match your filter.'}</p>
                            <Link to="/" className="btn btn-primary" style={{ marginTop: '0.8rem' }}>Submit an Application</Link>
                        </div>
                    ) : (
                        visible.map(c => <CandidateCard key={c.id} candidate={c} isAdmin={isAdmin} onToggle={toggleStatus} onRemove={removeCandidate} />)
                    )}
                </div>
            </div>
        </section>
    );
}

// =========================================
// 6. Shell: Navbar, Modal & App Root
// =========================================
function Navbar() {
    const count = useCandidateStore(s => s.candidates.length);
    const [menuOpen, setMenuOpen] = useState(false);

    return (
        <header className="navbar">
            <div className="container nav-container">
                <Link to="/" className="logo" onClick={() => setMenuOpen(false)}>Hire<span>Hub</span></Link>

                <button type="button" className="nav-toggle" aria-label="Toggle navigation" onClick={() => setMenuOpen(o => !o)}>
                    <i className={menuOpen ? 'fa-solid fa-xmark' : 'fa-solid fa-bars'} />
                </button>

                <nav className={menuOpen ? 'nav-links open' : 'nav-links'}>
                    <Link to="/" onClick={() => setMenuOpen(false)}>Home</Link>
                    <Link to="/applications" onClick={() => setMenuOpen(false)}>
                        Applications {count > 0 && <span className="nav-count">{count}</span>}
                    </Link>
                </nav>
            </div>
        </header>
    );
}

function SubmissionModal() {
    const { modalCandidate, setModalCandidate } = useContext(AppContext);
    const navigate = useNavigate();
    if (!modalCandidate) return null;

    return (
        <div className="modal-overlay active" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget) setModalCandidate(null); }}>
            <div className="modal-box glass-panel">
                <h3>Application Received</h3>
                <div className="modal-payload">
                    <p><strong>Name:</strong> {modalCandidate.name}</p>
                    <p><strong>Role:</strong> {modalCandidate.role}</p>
                    <p><strong>Email:</strong> {modalCandidate.email}</p>
                </div>
                <div className="actions-wrap" style={{ justifyContent: 'center' }}>
                    <button type="button" className="btn btn-primary" onClick={() => { setModalCandidate(null); navigate('/applications'); }}>View Applications</button>
                    <button type="button" className="btn btn-glass" onClick={() => setModalCandidate(null)}>Close</button>
                </div>
            </div>
        </div>
    );
}

export function App() {
    const loadCandidates = useCandidateStore(s => s.loadCandidates);
    useEffect(() => { loadCandidates(); }, [loadCandidates]);

    return (
        <AppProviders>
            <Navbar />
            <main>
                <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/applications" element={<ApplicationsPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </main>
            <SubmissionModal />
            <footer className="footer">© 2026 HireHub Core. Built with React.</footer>
        </AppProviders>
    );
}

if (typeof document !== 'undefined') {
    const rootEl = document.getElementById('root');
    if (rootEl) {
        createRoot(rootEl).render(
            <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                <App />
            </HashRouter>
        );
    }
}
