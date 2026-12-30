import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Minimum least-privilege scope required to send rescue alert emails via Gmail.
export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}
// Ensure the user can choose which Gmail account sends the rescue alert.
provider.setCustomParameters({ prompt: 'select_account' });

// Access token lives strictly in JS memory — never in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;
let isSigningIn = false;

export interface GmailSession {
  user: User;
  accessToken: string;
}

export function initGmailAuth(
  onConnected: (session: GmailSession) => void,
  onDisconnected: () => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      cachedUser = user;
      onConnected({ user, accessToken: cachedAccessToken });
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      cachedUser = null;
      onDisconnected();
    }
  });
}

export async function connectGmail(): Promise<GmailSession> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Gmail permission token. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    cachedUser = result.user;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function getConnectedGmailUser(): User | null {
  return cachedAccessToken ? cachedUser : null;
}

export function clearCachedGmailToken(): void {
  cachedAccessToken = null;
}

export async function disconnectGmail(): Promise<void> {
  cachedAccessToken = null;
  cachedUser = null;
  try {
    if (auth.currentUser) {
      await auth.signOut();
    }
  } catch {
    // Non-fatal if Firebase session is already cleared
  }
}
