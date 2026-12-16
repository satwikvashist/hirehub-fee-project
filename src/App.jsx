import React, { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { create } from 'zustand';
import './style.css';

// =========================================
// 1. Static Data & Validation Helpers
// =========================================
const STORAGE_KEY = 'hirehub-candidates-v1';
const GITHUB_API = 'https://api.github.com';

export const ROLES = [
    {
        id: 'full-stack-engineer',
        dept: 'Engineering',
        title: 'Full Stack Engineer',
        desc: 'Building resilient real-time interfaces and high-concurrency microservices.',
        tags: ['TypeScript', 'Node.js', 'PostgreSQL'],
        pay: '$95k — $130k',
        specUrl: 'https://news.ycombinator.com/jobs',
        highlights: [
            'Build accessible React UIs paired with fast REST APIs.',
            'Optimize PostgreSQL queries and maintain automated tests.',
            'Ship weekly product iterations with design and engineering peers.'
        ]
    },
    {
        id: 'product-ui-ux-designer',
        dept: 'Design',
        title: 'Product & UI/UX Designer',
        desc: 'Synthesizing design systems, micro-interactions, and human-centered design.',
        tags: ['Figma', 'Design Systems', 'Prototyping'],
        pay: '$85k — $115k',
        specUrl: 'https://dribbble.com/jobs',
        highlights: [
            'Maintain shared component tokens across desktop and mobile.',
            'Prototype interactive flows in Figma and run usability reviews.',
            'Partner with frontend engineers to ship responsive interfaces.'
        ]
    },
    {
        id: 'llm-ml-systems-engineer',
        dept: 'AI Systems',
        title: 'LLM / ML Systems Engineer',
        desc: 'Deploying efficient inference pipelines, retrieval architectures, and evals.',
        tags: ['Python', 'PyTorch', 'RAG'],
        pay: '$120k — $160k',
        specUrl: 'https://huggingface.co/jobs',
        highlights: [
            'Build low-latency inference services and automated eval pipelines.',
            'Improve retrieval relevance across hybrid search indexes.',
            'Track latency, cost, and safety metrics in production.'
        ]
    }
];

const ROLE_TITLES = ROLES.map(r => r.title);
const DEPARTMENTS = ['All', ...new Set(ROLES.map(r => r.dept))];
const EMPTY_DRAFT = { fullName: '', email: '', appliedRole: '', experienceYears: '', portfolioLink: '', pitch: '' };

export function isHttpUrl(value) {
    try {
        const u = new URL(value);
        return /^https?:$/.test(u.protocol) && !!u.hostname && !u.username && !u.password;
    } catch {
        return false;
    }
}

export function isEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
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

export function validateProfile(v) {
    const err = {};
    if (v.name.trim().length < 2) err.name = 'Enter at least 2 characters.';
    if (!isEmail(v.email.trim())) err.email = 'Enter a valid email address.';
    if (!isHttpUrl(v.portfolio.trim())) err.portfolio = 'Enter a full http:// or https:// address.';
    return err;
}

// =========================================
// 2. Zustand Global Store (Applications)
// =========================================
const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));

export const useCandidateStore = create((set, get) => ({
    candidates: [],
    loading: false,
    saving: false,
    error: '',

    async loadCandidates() {
        set({ loading: true, error: '' });
        try {
            await wait();
            const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
            if (!Array.isArray(saved)) throw new Error('Invalid storage');
            set({ candidates: saved });
        } catch {
            set({ error: 'Could not load applications from browser storage.' });
        } finally {
            set({ loading: false });
        }
    },

    async addCandidate(candidate) {
        set({ saving: true, error: '' });
        try {
            await wait();
            const candidates = [{ ...candidate, status: 'Applied' }, ...get().candidates];
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(candidates));
            set({ candidates });
            return true;
        } catch {
            set({ error: 'Could not save application. Check browser storage and retry.' });
            return false;
        } finally {
            set({ saving: false });
        }
    },

    async toggleStatus(id) {
        set({ saving: true, error: '' });
        try {
            await wait(80);
            const candidates = get().candidates.map(c =>
                c.id === id ? { ...c, status: c.status === 'Shortlisted' ? 'Applied' : 'Shortlisted' } : c
            );
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(candidates));
            set({ candidates });
        } catch {
            set({ error: 'Could not update application status.' });
        } finally {
            set({ saving: false });
        }
    },

    async removeCandidate(id) {
        set({ saving: true, error: '' });
        try {
            await wait(80);
            const candidates = get().candidates.filter(c => c.id !== id);
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(candidates));
            set({ candidates });
        } catch {
            set({ error: 'Could not remove application.' });
        } finally {
            set({ saving: false });
        }
    }
}));

// =========================================
// 3. Context API (Shared Profile & App Flow)
// =========================================
const ProfileContext = createContext(null);
const AppContext = createContext(null);

export function AppProviders({ children }) {
    const [profile, setProfile] = useState({ name: '', email: '', portfolio: '', about: '' });
    const [draft, setDraft] = useState(EMPTY_DRAFT);
    const [errors, setErrors] = useState({});
    const [modalCandidate, setModalCandidate] = useState(null);
    const [auth, setAuth] = useState(null); // null | { role: 'candidate', email } | { role: 'admin', username }

    const navigate = useNavigate();
    const rolesRef = useRef(null);
    const applyRef = useRef(null);
    const workspaceRef = useRef(null);
    const roleSelectRef = useRef(null);
    const pendingScroll = useRef(null);

    const refs = useMemo(() => ({ roles: rolesRef, apply: applyRef, workspace: workspaceRef }), []);

    const scrollTo = useCallback((key, route = '/') => {
        if (refs[key]?.current) {
            refs[key].current.scrollIntoView({ behavior: 'smooth' });
            return;
        }
        pendingScroll.current = key;
        navigate(route);
    }, [navigate, refs]);

    const flushScroll = useCallback(() => {
        const key = pendingScroll.current;
        if (!key) return;
        pendingScroll.current = null;
        requestAnimationFrame(() => refs[key]?.current?.scrollIntoView({ behavior: 'smooth' }));
    }, [refs]);

    const selectRole = useCallback(title => {
        setDraft(d => ({ ...d, appliedRole: title }));
        setErrors(e => ({ ...e, appliedRole: '' }));
        scrollTo('apply');
    }, [scrollTo]);

    const prefillFromProfile = useCallback(p => {
        setDraft(d => ({ ...d, fullName: p.name, email: p.email, portfolioLink: p.portfolio }));
        setErrors(e => ({ ...e, fullName: '', email: '', portfolioLink: '' }));
        scrollTo('apply');
        requestAnimationFrame(() => roleSelectRef.current?.focus({ preventScroll: true }));
    }, [scrollTo]);

    const prefillFromGitHub = useCallback(gh => {
        setDraft(d => ({
            ...d,
            fullName: gh.name || d.fullName,
            portfolioLink: gh.htmlUrl || d.portfolioLink,
            pitch: d.pitch || `${gh.bio} (${gh.publicRepos} public GitHub repos)`
        }));
        setErrors(e => ({ ...e, fullName: '', portfolioLink: '' }));
    }, []);

    const profileValue = useMemo(() => ({ profile, setProfile }), [profile]);
    const appValue = useMemo(() => ({
        draft, setDraft, errors, setErrors, modalCandidate, setModalCandidate, auth, setAuth,
        refs, roleSelectRef, scrollTo, flushScroll, selectRole, prefillFromProfile, prefillFromGitHub,
        logout: () => setAuth(null),
        resetDraft: () => { setDraft(EMPTY_DRAFT); setErrors({}); }
    }), [draft, errors, modalCandidate, auth, refs, scrollTo, flushScroll, selectRole, prefillFromProfile, prefillFromGitHub]);

    return (
        <ProfileContext.Provider value={profileValue}>
            <AppContext.Provider value={appValue}>{children}</AppContext.Provider>
        </ProfileContext.Provider>
    );
}

// =========================================
// 4. Shared UI Components
// =========================================
function Field({ id, name, label, value, onChange, onBlur, error, as = 'input', type = 'text', options = [], placeholder, required, inputRef, ...rest }) {
    const props = { id, name, ref: inputRef, value, onChange, onBlur, required, 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-err` : undefined };
    return (
        <div className="form-group">
            <label htmlFor={id}>{label + (required ? ' *' : '')}</label>
            {as === 'select' ? (
                <select {...props}>
                    <option value="" disabled>{placeholder || 'Select an option'}</option>
                    {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
            ) : as === 'textarea' ? (
                <textarea {...props} rows={3} maxLength={1000} placeholder={placeholder} />
            ) : (
                <input {...props} type={type} placeholder={placeholder} {...rest} />
            )}
            {error && <small id={`${id}-err`} className="field-error">{error}</small>}
        </div>
    );
}

const RoleCard = memo(function RoleCard({ role, isSelected, onSelect }) {
    return (
        <article className={isSelected ? 'role-card glass-panel role-card-selected' : 'role-card glass-panel'}>
            <div className="role-top">
                <span className="dept-badge">{role.dept}</span>
                <a href={role.specUrl} target="_blank" rel="noopener noreferrer" className="external-spec">
                    Spec <i className="fa-solid fa-arrow-up-right-from-square" />
                </a>
            </div>
            <h3>{role.title}</h3>
            <p className="role-desc">{role.desc}</p>
            <div className="role-tags">{role.tags.map(t => <span key={t}>{t}</span>)}</div>
            <div className="role-footer">
                <span className="role-comp">{role.pay}</span>
                <div className="role-actions-group">
                    <Link to={`/roles/${role.id}`} className="btn-outline btn-subtle">Details</Link>
                    <button type="button" className={isSelected ? 'btn-outline active' : 'btn-outline'} onClick={() => onSelect(role.title)}>
                        {isSelected ? 'Selected' : 'Select Role'}
                    </button>
                </div>
            </div>
        </article>
    );
});

const CandidateCard = memo(function CandidateCard({ candidate, isAdmin = false, onToggle, onRemove, disabled }) {
    const shortlisted = candidate.status === 'Shortlisted';
    return (
        <article className="candidate-card glass-panel">
            <div className="candidate-header">
                <h4>{candidate.name}</h4>
                <span className="candidate-time">{candidate.time}</span>
            </div>
            <div className="candidate-actions">
                <span className="candidate-role">{candidate.role} ({candidate.experience} yrs)</span>
                <span className={shortlisted ? 'status-badge shortlisted' : 'status-badge'}>{candidate.status}</span>
            </div>
            <div className="candidate-email">{candidate.email}</div>
            {candidate.pitch && <p className="candidate-pitch">{candidate.pitch}</p>}
            <div className="candidate-actions">
                <a href={candidate.portfolio} target="_blank" rel="noopener noreferrer" className="github-handle">Portfolio ↗</a>
                {isAdmin && (
                    <div className="role-actions-group">
                        <button type="button" className="btn-outline" disabled={disabled} onClick={() => onToggle(candidate.id)}>
                            {shortlisted ? 'Unshortlist' : 'Shortlist'}
                        </button>
                        <button type="button" className="btn-outline btn-danger" disabled={disabled} onClick={() => onRemove(candidate.id)}>
                            Remove
                        </button>
                    </div>
                )}
            </div>
        </article>
    );
});

// =========================================
// 5. GitHub REST API Lookup (fetch + debounce + states)
// =========================================
export function GitHubLookup() {
    const { prefillFromGitHub } = useContext(AppContext);
    const { setProfile } = useContext(ProfileContext);

    const [username, setUsername] = useState('');
    const [status, setStatus] = useState('empty');
    const [ghUser, setGhUser] = useState(null);
    const [error, setError] = useState('');
    const [retryTick, setRetryTick] = useState(0);
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        const clean = username.trim();
        if (!clean) {
            setStatus('empty');
            setGhUser(null);
            setError('');
            return undefined;
        }

        const controller = new AbortController();
        setStatus('loading');
        setError('');
        setSaved(false);

        const timer = setTimeout(async () => {
            try {
                const res = await fetch(`${GITHUB_API}/users/${encodeURIComponent(clean)}`, { signal: controller.signal });
                if (res.status === 404) throw new Error(`No GitHub user found for "${clean}".`);
                if (res.status === 403) throw new Error('GitHub API rate limit reached. Please retry shortly.');
                if (!res.ok) throw new Error('Could not fetch GitHub profile. Please retry.');

                const data = await res.json();
                setGhUser({
                    login: data.login,
                    name: data.name || data.login,
                    avatarUrl: data.avatar_url,
                    bio: data.bio || 'No public bio provided.',
                    htmlUrl: data.html_url,
                    publicRepos: data.public_repos ?? 0,
                    followers: data.followers ?? 0
                });
                setStatus('success');
            } catch (err) {
                if (err.name === 'AbortError') return;
                setGhUser(null);
                setError(err.message || 'Could not fetch GitHub profile.');
                setStatus('error');
            }
        }, 400);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [username, retryTick]);

    return (
        <div className="glass-panel card-pad">
            <span className="sub-heading">Live REST API Lookup</span>
            <h3>Import Profile from GitHub</h3>
            <p className="role-desc">Type a GitHub username to fetch live details and auto-fill your application.</p>

            <form className="github-row" onSubmit={e => { e.preventDefault(); if (username.trim()) setRetryTick(c => c + 1); }}>
                <input
                    type="search"
                    className="inline-input"
                    aria-label="GitHub username"
                    placeholder="e.g. octocat or gaearon"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                />
                {username.trim() && (
                    <button type="button" className="btn btn-glass" onClick={() => setUsername('')}>Clear</button>
                )}
            </form>

            {status === 'empty' && <div className="state-box">Enter a GitHub username above to preview public repos and bio.</div>}
            {status === 'loading' && <div className="state-box" role="status"><i className="fa-solid fa-spinner fa-spin" /> Fetching GitHub profile…</div>}
            {status === 'error' && (
                <div className="state-box error-box" role="alert">
                    <span>{error}</span>
                    <button type="button" className="btn btn-glass" onClick={() => setRetryTick(c => c + 1)}>Retry</button>
                </div>
            )}
            {status === 'success' && ghUser && (
                <div className="github-card">
                    <div className="github-top">
                        <img src={ghUser.avatarUrl} alt={`${ghUser.name} avatar`} className="github-avatar" />
                        <div>
                            <h4>{ghUser.name}</h4>
                            <a href={ghUser.htmlUrl} target="_blank" rel="noopener noreferrer" className="github-handle">@{ghUser.login} ↗</a>
                        </div>
                    </div>
                    <p className="role-desc">{ghUser.bio}</p>
                    <div className="github-stats">
                        <span>{ghUser.publicRepos} Public Repos</span>
                        <span>{ghUser.followers} Followers</span>
                    </div>
                    <div className="actions-wrap">
                        <button type="button" className="btn btn-primary" onClick={() => prefillFromGitHub(ghUser)}>Auto-fill Application</button>
                        <button
                            type="button"
                            className="btn btn-glass"
                            onClick={() => {
                                setProfile(p => ({ ...p, name: ghUser.name, portfolio: ghUser.htmlUrl, about: ghUser.bio }));
                                setSaved(true);
                            }}
                        >
                            {saved ? 'Saved to Portfolio ✓' : 'Save to Portfolio'}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

// =========================================
// 6. Main Page Sections
// =========================================
function Navbar() {
    const { scrollTo } = useContext(AppContext);
    const count = useCandidateStore(s => s.candidates.length);
    const [menuOpen, setMenuOpen] = useState(false);
    const navigate = useNavigate();
    const { pathname } = useLocation();

    const go = (e, id, route) => {
        e?.preventDefault();
        setMenuOpen(false);
        scrollTo(id, route);
    };

    return (
        <header className="navbar">
            <div className="container nav-container">
                <a href="#/" className="logo" onClick={e => { e.preventDefault(); setMenuOpen(false); if (pathname !== '/') navigate('/'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                    <span className="logo-mark"><i className="fa-solid fa-cube" /></span>
                    Hire<span>Hub</span>
                </a>

                <div className="nav-actions">
                    <a href="#apply" className="btn btn-primary" onClick={e => go(e, 'apply')}>Apply Now</a>
                    <button type="button" className="nav-toggle" aria-expanded={menuOpen} aria-label="Toggle navigation" onClick={() => setMenuOpen(o => !o)}>
                        <i className={menuOpen ? 'fa-solid fa-xmark' : 'fa-solid fa-bars'} />
                    </button>
                </div>

                <nav className={menuOpen ? 'nav-links open' : 'nav-links'} aria-label="Primary">
                    <a href="#roles" onClick={e => go(e, 'roles')}>Opportunities</a>
                    <a href="#apply" onClick={e => go(e, 'apply')}>Application Portal</a>
                    <Link to="/applications" onClick={() => setMenuOpen(false)}>
                        Applications {count > 0 && <span className="nav-count">{count}</span>}
                    </Link>
                    <Link to="/workspace/portfolio" onClick={() => { setMenuOpen(false); scrollTo('workspace', '/workspace/portfolio'); }}>
                        My Workspace
                    </Link>
                </nav>
            </div>
        </header>
    );
}

export function ApplicationForm() {
    const { draft, setDraft, errors, setErrors, refs, roleSelectRef, setModalCandidate, resetDraft } = useContext(AppContext);
    const { loading, saving, error: storeError, addCandidate } = useCandidateStore();
    const formRef = useRef(null);
    const busy = loading || saving;

    const update = (name, val) => {
        setDraft(d => ({ ...d, [name]: val }));
        if (errors[name]) setErrors(e => ({ ...e, [name]: '' }));
    };
    const blur = name => setErrors(e => ({ ...e, [name]: validateApp(draft)[name] || '' }));

    async function handleSubmit(e) {
        e.preventDefault();
        if (busy) return;
        const nextErr = validateApp(draft);
        setErrors(nextErr);
        if (Object.keys(nextErr).length > 0) {
            requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
            return;
        }
        const candidate = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            name: draft.fullName.trim(),
            email: draft.email.trim(),
            role: draft.appliedRole,
            experience: Number(String(draft.experienceYears).trim()),
            portfolio: draft.portfolioLink.trim(),
            pitch: draft.pitch.trim(),
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        if (await addCandidate(candidate)) {
            setModalCandidate(candidate);
            resetDraft();
        }
    }

    return (
        <section className="apply-section" id="apply" ref={refs.apply}>
            <div className="container form-wrapper">
                <GitHubLookup />
                <div className="glass-panel card-pad">
                    <div className="section-header text-left">
                        <span className="sub-heading">Intake Portal</span>
                        <h2>Submit Candidate Profile</h2>
                        <p>Enter your professional identity details below.</p>
                    </div>
                    <form id="candidateForm" ref={formRef} onSubmit={handleSubmit} noValidate>
                        {storeError && <p className="field-error" role="alert">{storeError}</p>}
                        <div className="form-row">
                            <Field id="fullName" name="fullName" label="Full Name" placeholder="e.g. Elena Rostova" required value={draft.fullName} error={errors.fullName} onChange={e => update('fullName', e.target.value)} onBlur={() => blur('fullName')} />
                            <Field id="email" name="email" label="Work Email" type="email" placeholder="elena@domain.io" required value={draft.email} error={errors.email} onChange={e => update('email', e.target.value)} onBlur={() => blur('email')} />
                        </div>
                        <div className="form-row">
                            <Field id="appliedRole" name="appliedRole" label="Selected Opening" as="select" options={ROLE_TITLES} placeholder="Select an active opening" required inputRef={roleSelectRef} value={draft.appliedRole} error={errors.appliedRole} onChange={e => update('appliedRole', e.target.value)} onBlur={() => blur('appliedRole')} />
                            <Field id="experienceYears" name="experienceYears" label="Experience Level" type="number" min={0} max={30} step={1} placeholder="Years (e.g. 3)" required value={draft.experienceYears} error={errors.experienceYears} onChange={e => update('experienceYears', e.target.value)} onBlur={() => blur('experienceYears')} />
                        </div>
                        <Field id="portfolioLink" name="portfolioLink" label="External Portfolio / Profile URL" type="url" placeholder="https://github.com/username" required value={draft.portfolioLink} error={errors.portfolioLink} onChange={e => update('portfolioLink', e.target.value)} onBlur={() => blur('portfolioLink')} />
                        <Field id="pitch" name="pitch" label="Key Achievements / Pitch" as="textarea" placeholder="Highlight your past technical projects..." value={draft.pitch} onChange={e => update('pitch', e.target.value)} />
                        <button type="submit" className="btn btn-primary btn-submit" disabled={busy}>
                            {loading ? 'Loading session…' : saving ? 'Saving application…' : <>Transmit Application <i className="fa-solid fa-paper-plane" /></>}
                        </button>
                    </form>
                </div>
            </div>
        </section>
    );
}

function LoginWindow() {
    const { setAuth } = useContext(AppContext);
    const { profile } = useContext(ProfileContext);
    const { candidates } = useCandidateStore();

    const [loginRole, setLoginRole] = useState('candidate'); // 'candidate' | 'admin'
    const [email, setEmail] = useState(profile.email || candidates[0]?.email || '');
    const [adminUser, setAdminUser] = useState('');
    const [adminPass, setAdminPass] = useState('');
    const [loginError, setLoginError] = useState('');

    function switchRole(nextRole) {
        setLoginRole(nextRole);
        setLoginError('');
    }

    function handleSubmit(e) {
        e.preventDefault();
        setLoginError('');

        if (loginRole === 'candidate') {
            const cleanEmail = email.trim().toLowerCase();
            if (!isEmail(cleanEmail)) {
                setLoginError('Enter a valid candidate email address.');
                return;
            }
            setAuth({ role: 'candidate', email: cleanEmail });
            return;
        }

        if (adminUser.trim() !== 'admin' || adminPass !== 'admin123') {
            setLoginError('Invalid admin credentials. Demo: admin / admin123.');
            return;
        }
        setAuth({ role: 'admin', username: 'admin' });
    }

    return (
        <div className="glass-panel card-pad login-card">
            <div className="section-header text-left" style={{ marginBottom: '1.25rem' }}>
                <span className="sub-heading">Applications Access</span>
                <h2>Portal Sign In</h2>
                <p>Choose your role to view or manage submitted applications.</p>
            </div>

            <div className="role-switcher" role="tablist" aria-label="Select login role">
                <button
                    type="button"
                    role="tab"
                    aria-selected={loginRole === 'candidate'}
                    className={loginRole === 'candidate' ? 'role-tab active' : 'role-tab'}
                    onClick={() => switchRole('candidate')}
                >
                    <i className="fa-solid fa-user" /> Candidate
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={loginRole === 'admin'}
                    className={loginRole === 'admin' ? 'role-tab active' : 'role-tab'}
                    onClick={() => switchRole('admin')}
                >
                    <i className="fa-solid fa-user-shield" /> Admin
                </button>
            </div>

            <form onSubmit={handleSubmit} noValidate>
                {loginError && <p className="field-error" role="alert" style={{ marginBottom: '0.85rem' }}>{loginError}</p>}

                {loginRole === 'candidate' ? (
                    <>
                        <Field
                            id="login-email"
                            name="email"
                            label="Candidate Email"
                            type="email"
                            placeholder="e.g. elena@domain.io"
                            required
                            value={email}
                            onChange={e => { setEmail(e.target.value); setLoginError(''); }}
                        />
                        <p className="login-hint">You will see applications submitted with this email and their current status.</p>
                    </>
                ) : (
                    <>
                        <Field
                            id="admin-user"
                            name="adminUser"
                            label="Admin Username"
                            placeholder="admin"
                            required
                            value={adminUser}
                            onChange={e => { setAdminUser(e.target.value); setLoginError(''); }}
                        />
                        <Field
                            id="admin-pass"
                            name="adminPass"
                            label="Admin Passcode"
                            type="password"
                            placeholder="••••••"
                            required
                            value={adminPass}
                            onChange={e => { setAdminPass(e.target.value); setLoginError(''); }}
                        />
                        <p className="login-hint">Demo Admin credentials: <strong>admin</strong> / <strong>admin123</strong></p>
                    </>
                )}

                <button type="submit" className="btn btn-primary btn-submit">
                    {loginRole === 'candidate' ? 'Continue as Candidate' : 'Sign In as Admin'}
                </button>
            </form>
        </div>
    );
}

export function ApplicationsPage() {
    const { auth, logout, scrollTo } = useContext(AppContext);
    const { candidates, loading, saving, error, toggleStatus, removeCandidate } = useCandidateStore();
    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState('All');
    const [sortBy, setSortBy] = useState('newest');

    useEffect(() => { window.scrollTo(0, 0); }, []);

    const isAdmin = auth?.role === 'admin';

    const scopedCandidates = useMemo(() => {
        if (!auth) return [];
        if (isAdmin) return candidates;
        return candidates.filter(c => c.email.trim().toLowerCase() === auth.email);
    }, [auth, candidates, isAdmin]);

    const visible = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = scopedCandidates.filter(c => {
            if (roleFilter !== 'All' && c.role !== roleFilter) return false;
            return !q || [c.name, c.email, c.role, c.pitch].some(v => v.toLowerCase().includes(q));
        });
        if (sortBy === 'exp-desc') return [...filtered].sort((a, b) => b.experience - a.experience);
        if (sortBy === 'exp-asc') return [...filtered].sort((a, b) => a.experience - b.experience);
        return filtered;
    }, [scopedCandidates, roleFilter, search, sortBy]);

    if (!auth) {
        return (
            <section className="applications-page">
                <div className="container">
                    <Link to="/" className="role-detail-back">← Back to Job Portal</Link>
                    <LoginWindow />
                </div>
            </section>
        );
    }

    return (
        <section className="applications-page" id="applications">
            <div className="container">
                <div className="portal-topbar">
                    <div>
                        <Link to="/" className="role-detail-back">← Back to Job Portal</Link>
                        <div className="section-header text-left" style={{ marginBottom: 0 }}>
                            <span className="sub-heading">{isAdmin ? 'Admin Review Queue' : 'Candidate Tracker'}</span>
                            <h2>{isAdmin ? 'All Submitted Applications' : 'My Submitted Applications'}</h2>
                        </div>
                    </div>

                    <div className="portal-session">
                        <span className="status-badge shortlisted">
                            {isAdmin ? 'Admin: admin' : `Candidate: ${auth.email}`}
                        </span>
                        <button type="button" className="btn btn-glass" onClick={logout}>Logout</button>
                    </div>
                </div>

                {error && <p role="alert" className="field-error">{error}</p>}

                {scopedCandidates.length > 0 && (
                    <div className="pipeline-controls glass-panel">
                        <input type="search" className="inline-input" placeholder="Search name, email, or pitch…" aria-label="Search candidates" value={search} onChange={e => setSearch(e.target.value)} />
                        <select className="inline-input" aria-label="Filter by role" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
                            <option value="All">All Roles</option>
                            {ROLE_TITLES.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <select className="inline-input" aria-label="Sort candidates" value={sortBy} onChange={e => setSortBy(e.target.value)}>
                            <option value="newest">Newest First</option>
                            <option value="exp-desc">Most Experience</option>
                            <option value="exp-asc">Least Experience</option>
                        </select>
                        <span className="pipeline-count">Showing {visible.length} of {scopedCandidates.length}</span>
                    </div>
                )}

                <div className="pipeline-grid">
                    {scopedCandidates.length === 0 ? (
                        <div className="empty-state glass-panel">
                            <i className="fa-regular fa-folder-open" />
                            <p>
                                {loading
                                    ? 'Loading session applications…'
                                    : isAdmin
                                        ? 'No applications submitted yet.'
                                        : `No applications found for ${auth.email}.`}
                            </p>
                            <button type="button" className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={() => scrollTo('apply')}>
                                Submit an Application
                            </button>
                        </div>
                    ) : visible.length === 0 ? (
                        <div className="empty-state glass-panel">
                            <p>No applications match your filter.</p>
                            <button type="button" className="btn btn-glass" style={{ marginTop: '0.8rem' }} onClick={() => { setSearch(''); setRoleFilter('All'); }}>
                                Reset Filters
                            </button>
                        </div>
                    ) : (
                        visible.map(c => (
                            <CandidateCard
                                key={c.id}
                                candidate={c}
                                isAdmin={isAdmin}
                                disabled={loading || saving}
                                onToggle={toggleStatus}
                                onRemove={removeCandidate}
                            />
                        ))
                    )}
                </div>
            </div>
        </section>
    );
}

// =========================================
// 7. Nested Workspace & Dynamic Role Routes
// =========================================
function PortfolioTab() {
    const { profile, setProfile } = useContext(ProfileContext);
    const { prefillFromProfile } = useContext(AppContext);
    const [draft, setDraft] = useState(profile);
    const [err, setErr] = useState({});
    const [editing, setEditing] = useState(!profile.name);

    function save(e) {
        e.preventDefault();
        const nextErr = validateProfile(draft);
        setErr(nextErr);
        if (Object.keys(nextErr).length > 0) return;
        setProfile(Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()])));
        setEditing(false);
    }

    return (
        <div>
            <h3>My Portfolio</h3>
            {editing ? (
                <form onSubmit={save} noValidate>
                    <Field id="p-name" name="name" label="Full Name" required value={draft.name} error={err.name} onChange={e => { setDraft(d => ({ ...d, name: e.target.value })); setErr(x => ({ ...x, name: '' })); }} />
                    <Field id="p-email" name="email" label="Email" type="email" required value={draft.email} error={err.email} onChange={e => { setDraft(d => ({ ...d, email: e.target.value })); setErr(x => ({ ...x, email: '' })); }} />
                    <Field id="p-url" name="portfolio" label="Portfolio URL" type="url" required value={draft.portfolio} error={err.portfolio} onChange={e => { setDraft(d => ({ ...d, portfolio: e.target.value })); setErr(x => ({ ...x, portfolio: '' })); }} />
                    <Field id="p-about" name="about" label="About Me" as="textarea" value={draft.about} onChange={e => setDraft(d => ({ ...d, about: e.target.value }))} />
                    <button type="submit" className="btn btn-primary">Save Profile</button>
                </form>
            ) : (
                <div className="workspace-profile">
                    <h4>{profile.name}</h4>
                    <p>{profile.about || 'Ready to explore new opportunities.'}</p>
                    <p>{profile.email}</p>
                    <a href={profile.portfolio} target="_blank" rel="noopener noreferrer">View My Work ↗</a>
                    <div className="actions-wrap">
                        <button type="button" className="btn btn-glass" onClick={() => { setDraft(profile); setEditing(true); }}>Edit Profile</button>
                        <button type="button" className="btn btn-primary" onClick={() => prefillFromProfile(profile)}>Use in Application</button>
                    </div>
                </div>
            )}
        </div>
    );
}

function DashboardTab() {
    const { candidates, loading, saving, error, loadCandidates } = useCandidateStore();
    const shortlisted = useMemo(() => candidates.filter(c => c.status === 'Shortlisted').length, [candidates]);
    const uniqueRoles = useMemo(() => new Set(candidates.map(c => c.role)).size, [candidates]);
    const stats = [['Applications', candidates.length], ['Shortlisted', shortlisted], ['Open Roles', ROLES.length], ['Roles Applied', uniqueRoles]];

    return (
        <div>
            <h3>Application Dashboard</h3>
            {error && <p role="alert" className="field-error">{error}</p>}
            <div className="dashboard-stats">
                {stats.map(([label, val]) => (
                    <div className="dashboard-stat" key={label}><strong>{val}</strong><span>{label}</span></div>
                ))}
            </div>
            <p className="role-desc">View or manage submitted applications in the dedicated portal.</p>
            <div className="actions-wrap">
                <Link to="/applications" className="btn btn-primary">Open Applications Portal →</Link>
                <button type="button" className="btn btn-glass" disabled={loading || saving} onClick={loadCandidates}>Refresh Stats</button>
            </div>
        </div>
    );
}

function WorkspaceLayout() {
    const { profile } = useContext(ProfileContext);
    const { refs, scrollTo } = useContext(AppContext);
    const { pathname } = useLocation();

    useEffect(() => {
        if (pathname.startsWith('/workspace')) scrollTo('workspace');
    }, [pathname, scrollTo]);

    return (
        <section className="workspace-section" id="workspace" ref={refs.workspace}>
            <div className="container form-wrapper">
                <div className="section-header">
                    <span className="sub-heading">My Workspace</span>
                    <h2>Profile &amp; Application Overview</h2>
                </div>
                <div className="glass-panel card-pad">
                    <nav className="workspace-tabs" aria-label="Workspace pages">
                        <NavLink to="/workspace/portfolio" className={({ isActive }) => (isActive || pathname === '/' ? 'active' : '')}>Portfolio</NavLink>
                        <NavLink to="/workspace/dashboard">Dashboard</NavLink>
                    </nav>
                    {profile.name && <p className="workspace-greeting">Workspace for {profile.name}</p>}
                    <Outlet />
                    <p className="workspace-note">Profile details last until reload. Applications are saved in this browser tab.</p>
                </div>
            </div>
        </section>
    );
}

function RoleDetailPage() {
    const { roleId } = useParams();
    const { selectRole } = useContext(AppContext);
    const role = ROLES.find(r => r.id === roleId);

    useEffect(() => { window.scrollTo(0, 0); }, []);

    if (!role) {
        return (
            <section className="role-detail-section">
                <div className="container">
                    <div className="glass-panel role-detail-card">
                        <h1>Role Not Found</h1>
                        <Link to="/" className="btn btn-primary" style={{ marginTop: '1rem' }}>Back to Openings</Link>
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="role-detail-section">
            <div className="container">
                <div className="glass-panel role-detail-card">
                    <Link to="/" className="role-detail-back">← Back to All Openings</Link>
                    <div className="role-top"><span className="dept-badge">{role.dept}</span><span className="role-comp">{role.pay}</span></div>
                    <h1>{role.title}</h1>
                    <p className="role-desc">{role.desc}</p>
                    <div className="role-tags" style={{ margin: '1rem 0' }}>{role.tags.map(t => <span key={t}>{t}</span>)}</div>
                    <ul className="role-detail-highlights">{role.highlights.map(h => <li key={h}>{h}</li>)}</ul>
                    <button type="button" className="btn btn-primary" onClick={() => selectRole(role.title)}>Select &amp; Apply for This Role</button>
                </div>
            </div>
        </section>
    );
}

function HomeLayout() {
    const { draft, refs, scrollTo, selectRole, flushScroll } = useContext(AppContext);
    const [dept, setDept] = useState('All');
    const visibleRoles = useMemo(() => (dept === 'All' ? ROLES : ROLES.filter(r => r.dept === dept)), [dept]);

    useEffect(() => { flushScroll(); }, [flushScroll]);

    return (
        <>
            <section className="hero">
                <div className="container">
                    <div className="pill-badge"><span className="pulse-dot" /><span>Season 2026 Cohort Hiring</span></div>
                    <h1>Crafting Tomorrow&apos;s <br /><span className="gradient-text">High-Impact Builders</span></h1>
                    <p>Step into teams pushing boundaries in design, AI, and systems engineering. Submit your profile and join world-class projects.</p>
                    <div className="hero-actions">
                        <a href="#apply" className="btn btn-primary" onClick={e => { e.preventDefault(); scrollTo('apply'); }}>
                            Start Application <i className="fa-solid fa-arrow-right" />
                        </a>
                        <a href="https://about.gitlab.com/handbook/" target="_blank" rel="noopener noreferrer" className="btn btn-glass">Culture Handbook ↗</a>
                    </div>
                </div>
            </section>

            <section className="roles-section" id="roles" ref={refs.roles}>
                <div className="container">
                    <div className="section-header">
                        <span className="sub-heading">Live Openings</span>
                        <h2>Find Your Next Challenge</h2>
                        <p>Curated opportunities across engineering and creative design.</p>
                    </div>
                    <div className="filter-pills" role="group" aria-label="Filter by department">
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
            <WorkspaceLayout />
        </>
    );
}

function SubmissionModal() {
    const { modalCandidate, setModalCandidate } = useContext(AppContext);
    const navigate = useNavigate();
    const isOpen = Boolean(modalCandidate);
    const overlayRef = useRef(null);
    const closeBtnRef = useRef(null);

    useEffect(() => {
        if (overlayRef.current) overlayRef.current.inert = !isOpen;
        if (isOpen) requestAnimationFrame(() => closeBtnRef.current?.focus());
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return undefined;
        const onKey = e => { if (e.key === 'Escape') setModalCandidate(null); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [isOpen, setModalCandidate]);

    return (
        <div ref={overlayRef} className={isOpen ? 'modal-overlay active' : 'modal-overlay'} role="dialog" aria-modal="true" aria-hidden={!isOpen} onClick={e => { if (e.target === overlayRef.current) setModalCandidate(null); }}>
            <div className="modal-box glass-panel">
                <div className="modal-icon"><i className="fa-solid fa-circle-check" /></div>
                <h3>Application Received</h3>
                {modalCandidate && (
                    <div className="modal-payload">
                        <p><strong>Name: </strong>{modalCandidate.name}</p>
                        <p><strong>Position: </strong>{modalCandidate.role}</p>
                        <p><strong>Experience: </strong>{modalCandidate.experience} Year(s)</p>
                        <p><strong>Email: </strong>{modalCandidate.email}</p>
                        <a href={modalCandidate.portfolio} target="_blank" rel="noopener noreferrer">Visit portfolio ↗</a>
                    </div>
                )}
                <div className="actions-wrap" style={{ justifyContent: 'center' }}>
                    <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                            setModalCandidate(null);
                            navigate('/applications');
                        }}
                    >
                        View Applications
                    </button>
                    <button ref={closeBtnRef} type="button" className="btn btn-glass" onClick={() => setModalCandidate(null)}>Dismiss</button>
                </div>
            </div>
        </div>
    );
}

// =========================================
// 8. Root App & Mount
// =========================================
export function App() {
    const loadCandidates = useCandidateStore(s => s.loadCandidates);
    useEffect(() => { loadCandidates(); }, [loadCandidates]);

    return (
        <AppProviders>
            <div className="ambient-glow glow-1" aria-hidden="true" />
            <div className="ambient-glow glow-2" aria-hidden="true" />
            <Navbar />
            <main>
                <Routes>
                    <Route path="/" element={<HomeLayout />}>
                        <Route index element={<PortfolioTab />} />
                        <Route path="workspace" element={<Outlet />}>
                            <Route index element={<Navigate to="portfolio" replace />} />
                            <Route path="portfolio" element={<PortfolioTab />} />
                            <Route path="dashboard" element={<DashboardTab />} />
                        </Route>
                    </Route>
                    <Route path="/applications" element={<ApplicationsPage />} />
                    <Route path="/roles/:roleId" element={<RoleDetailPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </main>
            <SubmissionModal />
            <footer className="footer">
                <div className="container footer-content">
                    <div className="logo"><span className="logo-mark"><i className="fa-solid fa-cube" /></span>Hire<span>Hub</span></div>
                    <div className="footer-links">
                        <a href="https://github.com" target="_blank" rel="noopener noreferrer">GitHub</a>
                        <a href="https://wellfound.com" target="_blank" rel="noopener noreferrer">Wellfound</a>
                        <a href="https://dribbble.com" target="_blank" rel="noopener noreferrer">Dribbble</a>
                    </div>
                </div>
                <div className="footer-bottom">© 2026 HireHub Core. Built with React &amp; semantic standards.</div>
            </footer>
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
