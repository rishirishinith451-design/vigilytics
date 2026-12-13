import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: "AIzaSyD8ICSUmFIMrDNP2RMGkdzldww3P_Wr18o",
  authDomain: "vigilytics-68875.firebaseapp.com",
  projectId: "vigilytics-68875",
  storageBucket: "vigilytics-68875.firebasestorage.app",
  messagingSenderId: "1029161852517",
  appId: "1:1029161852517:web:f2da65366ec2b76b14f08c",
  measurementId: "G-JH7TE6K5VC",
  firestoreDatabaseId: "(default)"
};

// Initialize Firebase App using provisioned configuration
export const firebaseApp = initializeApp(firebaseConfig);

// Connect to the specific provisioned Firestore database ID
export const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

// Initialize Firebase Authentication
export const auth = getAuth(firebaseApp);

// Initialize Firebase Storage for optional authenticated file attachments
export const storage = getStorage(firebaseApp);

// Google OAuth Provider (select_account ensures explicit account chooser)
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain;
export const FIREBASE_STORAGE_BUCKET = firebaseConfig.storageBucket || '';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirestoreConnectionState {
  status: 'checking' | 'connected' | 'offline' | 'error';
  message: string;
  projectId: string;
  databaseId: string;
}

let connectionState: FirestoreConnectionState = {
  status: 'checking',
  message: 'Verifying Cloud Firestore connection...',
  projectId: FIREBASE_PROJECT_ID,
  databaseId: FIREBASE_DATABASE_ID,
};

const connectionListeners = new Set<(state: FirestoreConnectionState) => void>();

function updateConnectionState(next: FirestoreConnectionState): void {
  connectionState = next;
  connectionListeners.forEach((cb) => {
    try {
      cb(next);
    } catch {}
  });
}

export function getFirestoreConnectionState(): FirestoreConnectionState {
  return connectionState;
}

export function subscribeFirestoreConnection(
  cb: (state: FirestoreConnectionState) => void
): () => void {
  connectionListeners.add(cb);
  cb(connectionState);
  return () => {
    connectionListeners.delete(cb);
  };
}

// Validate real Cloud Firestore reachability on startup
export async function testConnection(): Promise<FirestoreConnectionState> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    const connected: FirestoreConnectionState = {
      status: 'connected',
      message: 'Connected to Cloud Firestore',
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
    };
    updateConnectionState(connected);
    return connected;
  } catch (error: any) {
    const code = String(error?.code || '');
    const msg = String(error?.message || '');

    if (msg.includes('the client is offline') || code === 'unavailable') {
      console.error('Please check your Firebase configuration. Firestore client is offline.');
      const offline: FirestoreConnectionState = {
        status: 'offline',
        message: 'Cloud Firestore is unreachable (client offline). Check network or Firebase configuration.',
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
      };
      updateConnectionState(offline);
      return offline;
    }

    // A permission-denied response on the probe doc confirms live server communication
    // and confirms our default-deny Firestore security rules are actively enforced.
    if (code === 'permission-denied' || msg.toLowerCase().includes('permission')) {
      const connected: FirestoreConnectionState = {
        status: 'connected',
        message: 'Connected to Cloud Firestore (security rules active)',
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
      };
      updateConnectionState(connected);
      return connected;
    }

    const errored: FirestoreConnectionState = {
      status: 'error',
      message: msg || 'Unable to verify Firestore connection.',
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
    };
    updateConnectionState(errored);
    return errored;
  }
}

// Trigger startup connectivity verification in browser environments
if (typeof window !== 'undefined') {
  void testConnection();
}