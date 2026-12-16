import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TextDecoder, TextEncoder } from 'util';
import {
    App,
    ApplicationForm,
    ApplicationsPage,
    AppProviders,
    GitHubLookup,
    isHttpUrl,
    useCandidateStore,
    validateApp,
    validateProfile
} from './App.jsx';

if (!globalThis.TextEncoder) globalThis.TextEncoder = TextEncoder;
if (!globalThis.TextDecoder) globalThis.TextDecoder = TextDecoder;
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = jest.fn();
}
if (typeof window !== 'undefined') {
    window.scrollTo = jest.fn();
}

function renderWithProviders(ui, initialEntries = ['/']) {
    return render(
        <MemoryRouter initialEntries={initialEntries} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <AppProviders>{ui}</AppProviders>
        </MemoryRouter>
    );
}

describe('HireHub Unit & Component Tests', () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        sessionStorage.clear();
        useCandidateStore.setState({ candidates: [], loading: false, saving: false, error: '' });
        global.fetch = jest.fn();
    });

    afterEach(() => {
        global.fetch = originalFetch;
    });

    test('validates URLs, application fields, and profile fields', () => {
        expect(isHttpUrl('https://github.com/octocat')).toBe(true);
        expect(isHttpUrl('javascript:alert(1)')).toBe(false);

        const appErrors = validateApp({
            fullName: '',
            email: 'bad',
            appliedRole: '',
            experienceYears: '99',
            portfolioLink: 'bad',
            pitch: ''
        });
        expect(Object.keys(appErrors)).toHaveLength(5);

        expect(
            validateProfile({ name: 'Elena', email: 'elena@domain.io', portfolio: 'https://github.com/elena', about: '' })
        ).toEqual({});
    });

    test('ApplicationForm shows inline errors then submits valid candidate into Zustand store', async () => {
        renderWithProviders(<ApplicationForm />);

        fireEvent.click(screen.getByRole('button', { name: /transmit application/i }));
        expect(screen.getByText('Enter at least 2 characters for your name.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Elena Rostova' } });
        fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'elena@domain.io' } });
        fireEvent.change(screen.getByLabelText(/selected opening/i), { target: { value: 'Full Stack Engineer' } });
        fireEvent.change(screen.getByLabelText(/experience level/i), { target: { value: '4' } });
        fireEvent.change(screen.getByLabelText(/external portfolio/i), { target: { value: 'https://github.com/elena' } });

        fireEvent.click(screen.getByRole('button', { name: /transmit application/i }));

        await waitFor(() => expect(useCandidateStore.getState().candidates).toHaveLength(1));
        expect(useCandidateStore.getState().candidates[0].name).toBe('Elena Rostova');
    });

    test('GitHubLookup handles empty, loading, success, error, and retry states', async () => {
        global.fetch
            .mockResolvedValueOnce({ ok: false, status: 404 })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    login: 'octocat',
                    name: 'The Octocat',
                    avatar_url: 'https://avatars.githubusercontent.com/u/583231',
                    bio: 'GitHub mascot',
                    html_url: 'https://github.com/octocat',
                    public_repos: 8,
                    followers: 1000
                })
            });

        renderWithProviders(<GitHubLookup />);

        expect(screen.getByText(/enter a github username above/i)).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/github username/i), { target: { value: 'octocat' } });
        expect(screen.getByRole('status')).toHaveTextContent(/fetching github profile/i);

        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/no github user found/i));

        fireEvent.click(screen.getByRole('button', { name: /retry/i }));
        await waitFor(() => expect(screen.getByText('The Octocat')).toBeInTheDocument());
    });

    test('ApplicationsPage enforces Candidate vs Admin login and role permissions', async () => {
        useCandidateStore.setState({
            candidates: [
                {
                    id: '1',
                    name: 'Elena Rostova',
                    email: 'elena@domain.io',
                    role: 'Full Stack Engineer',
                    experience: 4,
                    portfolio: 'https://github.com/elena',
                    pitch: '',
                    time: '10:00',
                    status: 'Applied'
                },
                {
                    id: '2',
                    name: 'Marcus Vance',
                    email: 'marcus@vance.dev',
                    role: 'Product & UI/UX Designer',
                    experience: 6,
                    portfolio: 'https://github.com/marcus',
                    pitch: '',
                    time: '10:05',
                    status: 'Shortlisted'
                }
            ]
        });

        renderWithProviders(<ApplicationsPage />, ['/applications']);

        // 2-option login window appears first
        expect(screen.getByRole('tab', { name: /candidate/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /admin/i })).toBeInTheDocument();

        // Candidate login shows only own application, without Admin actions
        fireEvent.change(screen.getByLabelText(/candidate email/i), { target: { value: 'elena@domain.io' } });
        fireEvent.click(screen.getByRole('button', { name: /continue as candidate/i }));

        expect(screen.getByText('Elena Rostova')).toBeInTheDocument();
        expect(screen.queryByText('Marcus Vance')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /shortlist/i })).not.toBeInTheDocument();

        // Logout and switch to Admin login
        fireEvent.click(screen.getByRole('button', { name: /logout/i }));
        fireEvent.click(screen.getByRole('tab', { name: /admin/i }));

        fireEvent.change(screen.getByLabelText(/admin username/i), { target: { value: 'admin' } });
        fireEvent.change(screen.getByLabelText(/admin passcode/i), { target: { value: 'wrong' } });
        fireEvent.click(screen.getByRole('button', { name: /sign in as admin/i }));
        expect(screen.getByRole('alert')).toHaveTextContent(/invalid admin credentials/i);

        fireEvent.change(screen.getByLabelText(/admin passcode/i), { target: { value: 'admin123' } });
        fireEvent.click(screen.getByRole('button', { name: /sign in as admin/i }));

        // Admin sees all applications and Shortlist/Remove controls
        expect(screen.getByText('Elena Rostova')).toBeInTheDocument();
        expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: /remove/i })).toHaveLength(2);
    });

    test('renders full App with dynamic role route and nested workspace dashboard route', () => {
        const { unmount } = render(
            <MemoryRouter
                initialEntries={['/roles/full-stack-engineer']}
                future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
            >
                <App />
            </MemoryRouter>
        );
        expect(screen.getByRole('heading', { name: 'Full Stack Engineer' })).toBeInTheDocument();
        unmount();

        render(
            <MemoryRouter
                initialEntries={['/workspace/dashboard']}
                future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
            >
                <App />
            </MemoryRouter>
        );
        expect(screen.getByRole('heading', { name: 'Application Dashboard' })).toBeInTheDocument();
    });
});
