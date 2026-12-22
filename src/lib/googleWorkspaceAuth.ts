import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup } from 'firebase/auth';
import { auth } from './firebase';

// Least-privilege Google Workspace scopes configured for BridalVault
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

const workspaceProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  workspaceProvider.addScope(scope);
}
workspaceProvider.setCustomParameters({ prompt: 'consent' });

// In-memory token cache ONLY — never persisted to localStorage or sessionStorage
let cachedWorkspaceToken: string | null = null;
const listeners = new Set<(connected: boolean) => void>();

function notifyListeners() {
  const connected = Boolean(cachedWorkspaceToken);
  for (const listener of listeners) {
    listener(connected);
  }
}

// Automatically clear cached token whenever the signed-in user signs out
onAuthStateChanged(auth, (fbUser) => {
  if (!fbUser && cachedWorkspaceToken) {
    cachedWorkspaceToken = null;
    notifyListeners();
  }
});

export function isWorkspaceConnected(): boolean {
  return Boolean(cachedWorkspaceToken);
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceToken;
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceToken = null;
  notifyListeners();
}

export function subscribeWorkspaceAuth(listener: (connected: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function connectGoogleWorkspace(): Promise<string> {
  const result = await signInWithPopup(auth, workspaceProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google did not return an access token. Please allow pop-ups and try again.');
  }
  cachedWorkspaceToken = credential.accessToken;
  notifyListeners();
  return credential.accessToken;
}
