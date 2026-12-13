import {
  ConfirmationResult,
  RecaptchaVerifier,
  User,
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import { doc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { AppUser, AuthProviderType, AuthSession, UserPreferences } from '../types/auth';

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  compactMode: false,
  defaultClinicalDetail: 'concise',
  saveSearchHistory: true,
  privacyWarningAcknowledged: false,
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

function clampString(value: string | null | undefined, maxLen: number): string {
  return String(value || '').trim().slice(0, maxLen);
}

function resolveProvider(user: User, override?: 'email_password' | 'google' | 'phone'): 'email_password' | 'google' | 'phone' {
  if (override) return override;
  const ids = user.providerData.map((p) => p.providerId);
  if (ids.includes('google.com')) return 'google';
  if (ids.includes('phone')) return 'phone';
  return 'email_password';
}

function buildFallbackName(user: User, preferredName?: string): string {
  const candidate = clampString(preferredName || user.displayName, 120);
  if (candidate.length >= 1) return candidate;
  if (user.email) {
    const localPart = user.email.split('@')[0]?.replace(/[._-]+/g, ' ').trim();
    if (localPart) return clampString(localPart, 120);
  }
  if (user.phoneNumber) {
    return clampString(`User ${user.phoneNumber.slice(-4)}`, 120);
  }
  return 'Vigilytics Clinician';
}

export function mapFirebaseAuthError(error: unknown, context?: 'email' | 'google' | 'phone' | 'reset'): string {
  const code = String((error as any)?.code || '');
  const rawMessage = String((error as any)?.message || '');

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/user-not-found':
      return 'No account was found with this email address. Please create an account first.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email address. Please sign in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with uppercase, lowercase, and a number.';
    case 'auth/missing-password':
      return 'Please enter your password.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/too-many-requests':
      return 'Too many attempts detected. Please wait a few minutes or reset your password.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase. Check your internet connection and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled before completion.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with the same email using a different sign-in method.';
    case 'auth/unauthorized-domain':
      return 'This app domain is not yet listed under Firebase Console > Authentication > Settings > Authorized domains.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      if (context === 'phone') {
        return 'Phone SMS authentication is not enabled yet in Firebase Console. Enable Phone under Authentication > Sign-in method.';
      }
      if (context === 'google') {
        return 'Google sign-in is not enabled in Firebase Console. Enable Google under Authentication > Sign-in method.';
      }
      return 'Email/Password sign-in is not enabled yet in Firebase Console. Enable Email/Password under Authentication > Sign-in method.';
    case 'auth/invalid-phone-number':
      return 'Invalid phone number. Include a valid country code and phone digits (e.g. +91 9876543210).';
    case 'auth/missing-phone-number':
      return 'Please enter your phone number.';
    case 'auth/invalid-verification-code':
      return 'Incorrect verification code. Please check the 6-digit SMS code and try again.';
    case 'auth/code-expired':
      return 'This verification code has expired. Tap Resend OTP to receive a new code.';
    case 'auth/session-expired':
      return 'Verification session expired. Please request a new SMS OTP.';
    case 'auth/captcha-check-failed':
    case 'auth/missing-app-credential':
    case 'auth/invalid-app-credential':
      return 'reCAPTCHA verification failed. Please refresh and try sending the SMS code again.';
    case 'auth/billing-not-enabled':
      return 'Firebase Phone SMS requires billing (Blaze plan) or test phone numbers configured in Firebase Console > Authentication > Sign-in method > Phone.';
    case 'auth/quota-exceeded':
      return 'SMS verification quota exceeded for this Firebase project. Please try again later or use Email/Google sign-in.';
    default:
      if (rawMessage && !rawMessage.startsWith('{')) {
        return rawMessage.replace(/^Firebase:\s*/i, '');
      }
      return 'Authentication failed. Please check your details and try again.';
  }
}

export function validateEmailAddress(email: string): string | null {
  const clean = email.trim();
  if (!clean) return 'Email address is required.';
  if (!EMAIL_REGEX.test(clean)) return 'Please enter a valid email address.';
  return null;
}

export function validatePasswordPolicy(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Z]/.test(password)) return 'Password must include at least one uppercase letter.';
  if (!/[a-z]/.test(password)) return 'Password must include at least one lowercase letter.';
  if (!/\d/.test(password)) return 'Password must include at least one number.';
  return null;
}

export function validatePhoneNumber(phone: string): string | null {
  const normalized = phone.replace(/[\s\-()]/g, '').trim();
  if (!normalized) return 'Phone number is required.';
  if (!E164_PHONE_REGEX.test(normalized)) {
    return 'Enter a valid international phone number including country code (e.g. +919876543210).';
  }
  return null;
}

function mapFirebaseUserToAppUser(
  fbUser: User,
  profileData?: Record<string, any> | null,
  overrideProvider?: 'email_password' | 'google' | 'phone'
): AppUser {
  const provider: AuthProviderType =
    (profileData?.provider as AuthProviderType) || resolveProvider(fbUser, overrideProvider);
  const createdAtIso =
    profileData?.createdAt?.toDate?.()?.toISOString?.() ||
    fbUser.metadata.creationTime ||
    new Date().toISOString();
  const lastLoginIso =
    profileData?.lastLogin?.toDate?.()?.toISOString?.() ||
    fbUser.metadata.lastSignInTime ||
    new Date().toISOString();

  const name = buildFallbackName(fbUser, profileData?.displayName);

  return {
    id: fbUser.uid,
    name,
    displayName: name,
    email: profileData?.email || fbUser.email || undefined,
    emailVerified: fbUser.emailVerified,
    phoneNumber: profileData?.phoneNumber || fbUser.phoneNumber || undefined,
    phoneVerified: Boolean(fbUser.phoneNumber),
    avatar: profileData?.photoURL || fbUser.photoURL || undefined,
    provider,
    role: profileData?.role || 'user',
    createdAt: createdAtIso,
    lastLoginAt: lastLoginIso,
  };
}

class AuthService {
  private currentSession: AuthSession = {
    user: null,
    token: null,
    isAuthenticated: false,
    isInitializing: true,
  };

  private listeners: Array<(session: AuthSession) => void> = [];
  private recaptchaVerifier: RecaptchaVerifier | null = null;
  private phoneConfirmation: ConfirmationResult | null = null;
  private pendingPhoneNumber: string | null = null;
  private profileSyncQueues = new Map<string, Promise<Record<string, any> | null>>();
  private lastProfileSyncAt = new Map<string, number>();
  private verifiedProfileCache = new Map<string, Record<string, any>>();

  constructor() {
    onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        this.verifiedProfileCache.clear();
        this.lastProfileSyncAt.clear();
        this.currentSession = {
          user: null,
          token: null,
          isAuthenticated: false,
          isInitializing: false,
        };
        this.notifyListeners();
        return;
      }

      try {
        const [idToken, profileData] = await Promise.all([
          fbUser.getIdToken().catch(() => null),
          this.ensureUserProfile(fbUser),
        ]);

        const appUser = mapFirebaseUserToAppUser(fbUser, profileData);
        this.currentSession = {
          user: appUser,
          token: idToken,
          isAuthenticated: true,
          isInitializing: false,
        };
        this.notifyListeners();
      } catch (err) {
        console.error('[Vigilytics Auth] Profile hydration warning:', err);
        const idToken = await fbUser.getIdToken().catch(() => null);
        this.currentSession = {
          user: mapFirebaseUserToAppUser(fbUser, null),
          token: idToken,
          isAuthenticated: true,
          isInitializing: false,
        };
        this.notifyListeners();
      }
    });
  }

  public subscribe(callback: (session: AuthSession) => void): () => void {
    this.listeners.push(callback);
    callback(this.currentSession);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  private notifyListeners(): void {
    this.listeners.forEach((cb) => {
      try {
        cb(this.currentSession);
      } catch {}
    });
  }

  public getSession(): AuthSession {
    return this.currentSession;
  }

  public getCurrentUser(): AppUser | null {
    return this.currentSession.user;
  }

  public getToken(): string | null {
    return this.currentSession.token;
  }

  public getAuthHeaders(): Record<string, string> {
    if (!this.currentSession.token) return {};
    return { Authorization: `Bearer ${this.currentSession.token}` };
  }

  public isAuthenticated(): boolean {
    return this.currentSession.isAuthenticated && Boolean(auth.currentUser);
  }

  /**
   * Ensures a Firestore profile document exists at /users/{uid}.
   * Serialized per UID and executed inside an atomic Firestore transaction
   * so concurrent calls (e.g. onAuthStateChanged + signInWithGoogle) never race a duplicate create.
   */
  public async ensureUserProfile(
    fbUser: User,
    overrides?: {
      displayName?: string;
      phoneNumber?: string;
      provider?: 'email_password' | 'google' | 'phone';
      recordLogin?: boolean;
    }
  ): Promise<Record<string, any> | null> {
    const uid = fbUser.uid;
    const hasOverrides = Boolean(
      overrides?.displayName || overrides?.phoneNumber || overrides?.provider || overrides?.recordLogin
    );
    if (!hasOverrides && this.verifiedProfileCache.has(uid)) {
      return this.verifiedProfileCache.get(uid) || null;
    }

    const prev = this.profileSyncQueues.get(uid) || Promise.resolve(null);

    const next = prev
      .catch(() => null)
      .then(async () => {
        const userPath = `users/${uid}`;
        const userRef = doc(db, 'users', uid);
        const provider = resolveProvider(fbUser, overrides?.provider);

        let attemptedOp: OperationType = OperationType.GET;

        try {
          const result = await runTransaction(db, async (tx) => {
            attemptedOp = OperationType.GET;
            const existingSnap = await tx.get(userRef);

            if (!existingSnap.exists()) {
              attemptedOp = OperationType.CREATE;
              const displayName = buildFallbackName(fbUser, overrides?.displayName);
              const email = clampString(fbUser.email, 254);
              const phoneNumber = clampString(overrides?.phoneNumber || fbUser.phoneNumber, 32);
              const photoURL = clampString(fbUser.photoURL, 512);

              const newProfile = {
                uid,
                ownerId: uid,
                displayName,
                email,
                phoneNumber,
                photoURL,
                provider,
                role: 'user',
                preferences: { ...DEFAULT_USER_PREFERENCES },
                createdAt: serverTimestamp(),
                lastLogin: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };

              tx.set(userRef, newProfile);
              this.lastProfileSyncAt.set(uid, Date.now());

              const hydrated = {
                ...newProfile,
                createdAt: new Date(),
                lastLogin: new Date(),
                updatedAt: new Date(),
              };
              this.verifiedProfileCache.set(uid, hydrated);
              return hydrated;
            }

            const existing = existingSnap.data();
            this.verifiedProfileCache.set(uid, existing);
            const recentlySynced = Date.now() - (this.lastProfileSyncAt.get(uid) || 0) < 5000;
            const hasExplicitFieldOverride = Boolean(overrides?.displayName || overrides?.phoneNumber);

            if (hasExplicitFieldOverride || (overrides?.recordLogin && !recentlySynced)) {
              attemptedOp = OperationType.UPDATE;
              const nextDisplayName =
                clampString(
                  overrides?.displayName || fbUser.displayName || existing.displayName,
                  120
                ) || buildFallbackName(fbUser);
              const nextEmail = clampString(fbUser.email || existing.email, 254);
              const nextPhone = clampString(
                overrides?.phoneNumber || fbUser.phoneNumber || existing.phoneNumber,
                32
              );
              const nextPhoto = clampString(fbUser.photoURL || existing.photoURL, 512);

              const updatePayload = {
                displayName: nextDisplayName,
                email: nextEmail,
                phoneNumber: nextPhone,
                photoURL: nextPhoto,
                provider,
                lastLogin: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };

              tx.update(userRef, updatePayload);
              this.lastProfileSyncAt.set(uid, Date.now());

              return {
                ...existing,
                ...updatePayload,
                lastLogin: new Date(),
                updatedAt: new Date(),
              };
            }

            return existing;
          });

          return result;
        } catch (err) {
          handleFirestoreError(err, attemptedOp, userPath);
        }
      });

    this.profileSyncQueues.set(uid, next);
    try {
      return await next;
    } finally {
      if (this.profileSyncQueues.get(uid) === next) {
        this.profileSyncQueues.delete(uid);
      }
    }
  }

  // 1. Real Firebase Email & Password Registration
  public async registerWithEmail(params: {
    name: string;
    email: string;
    password: string;
    confirmPassword: string;
    phoneNumber?: string;
  }): Promise<{ user: AppUser; verificationEmailSent: boolean }> {
    const cleanName = params.name.trim();
    if (cleanName.length < 2) {
      throw new Error('Please enter your full name (at least 2 characters).');
    }
    const emailErr = validateEmailAddress(params.email);
    if (emailErr) throw new Error(emailErr);

    const passwordErr = validatePasswordPolicy(params.password);
    if (passwordErr) throw new Error(passwordErr);

    if (params.password !== params.confirmPassword) {
      throw new Error('Passwords do not match.');
    }

    const cleanPhone = params.phoneNumber ? params.phoneNumber.replace(/[\s\-()]/g, '').trim() : '';
    if (cleanPhone) {
      const phoneErr = validatePhoneNumber(cleanPhone);
      if (phoneErr) throw new Error(phoneErr);
    }

    try {
      await setPersistence(auth, browserLocalPersistence);
      const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);

      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});

      const profileData = await this.ensureUserProfile(cred.user, {
        displayName: cleanName,
        phoneNumber: cleanPhone || undefined,
        provider: 'email_password',
        recordLogin: true,
      });

      let verificationEmailSent = false;
      try {
        await sendEmailVerification(cred.user);
        verificationEmailSent = true;
      } catch {
        // Non-fatal if SMTP/verification rate-limited
      }

      const idToken = await cred.user.getIdToken().catch(() => null);
      const appUser = mapFirebaseUserToAppUser(cred.user, profileData, 'email_password');
      this.currentSession = {
        user: appUser,
        token: idToken,
        isAuthenticated: true,
        isInitializing: false,
      };
      this.notifyListeners();

      return { user: appUser, verificationEmailSent };
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'email'));
    }
  }

  // 2. Real Firebase Email & Password Sign-In
  public async signInWithEmail(
    email: string,
    password: string,
    rememberMe = true
  ): Promise<AppUser> {
    const emailErr = validateEmailAddress(email);
    if (emailErr) throw new Error(emailErr);
    if (!password) throw new Error('Please enter your password.');

    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);

      const profileData = await this.ensureUserProfile(cred.user, {
        provider: 'email_password',
        recordLogin: true,
      });

      const idToken = await cred.user.getIdToken().catch(() => null);
      const appUser = mapFirebaseUserToAppUser(cred.user, profileData, 'email_password');
      this.currentSession = {
        user: appUser,
        token: idToken,
        isAuthenticated: true,
        isInitializing: false,
      };
      this.notifyListeners();
      return appUser;
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'email'));
    }
  }

  // 3. Real Firebase Google Sign-In (Popup)
  public async signInWithGoogle(): Promise<AppUser> {
    try {
      await setPersistence(auth, browserLocalPersistence);
      const cred = await signInWithPopup(auth, googleProvider);

      const profileData = await this.ensureUserProfile(cred.user, {
        provider: 'google',
        recordLogin: true,
      });

      const idToken = await cred.user.getIdToken().catch(() => null);
      const appUser = mapFirebaseUserToAppUser(cred.user, profileData, 'google');
      this.currentSession = {
        user: appUser,
        token: idToken,
        isAuthenticated: true,
        isInitializing: false,
      };
      this.notifyListeners();
      return appUser;
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'google'));
    }
  }

  // 4. Real Firebase Phone Auth — Step 1: Send SMS OTP via RecaptchaVerifier
  public clearRecaptcha(): void {
    if (this.recaptchaVerifier) {
      try {
        this.recaptchaVerifier.clear();
      } catch {}
      this.recaptchaVerifier = null;
    }
  }

  public async sendPhoneOtp(
    phoneNumber: string,
    recaptchaContainerId: string
  ): Promise<{ message: string; phoneNumber: string }> {
    const normalized = phoneNumber.replace(/[\s\-()]/g, '').trim();
    const phoneErr = validatePhoneNumber(normalized);
    if (phoneErr) throw new Error(phoneErr);

    const container = document.getElementById(recaptchaContainerId);
    if (!container) {
      throw new Error('Verification container is not ready. Please try again.');
    }

    // Reset any stale reCAPTCHA instance cleanly before re-rendering
    this.clearRecaptcha();
    container.innerHTML = '';

    try {
      await setPersistence(auth, browserLocalPersistence);
      this.recaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
        size: 'invisible',
      });
      await this.recaptchaVerifier.render();
      const confirmation = await signInWithPhoneNumber(auth, normalized, this.recaptchaVerifier);
      this.phoneConfirmation = confirmation;
      this.pendingPhoneNumber = normalized;
      return {
        phoneNumber: normalized,
        message: `Verification code sent via SMS to ${normalized}.`,
      };
    } catch (err) {
      this.clearRecaptcha();
      throw new Error(mapFirebaseAuthError(err, 'phone'));
    }
  }

  // 4. Real Firebase Phone Auth — Step 2: Confirm 6-Digit SMS OTP
  public async verifyPhoneOtp(params: { code: string; name?: string }): Promise<AppUser> {
    const cleanCode = params.code.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error('Please enter the 6-digit SMS verification code.');
    }
    if (!this.phoneConfirmation) {
      throw new Error('No active verification session. Please request a new SMS code.');
    }

    try {
      const cred = await this.phoneConfirmation.confirm(cleanCode);
      const cleanName = params.name?.trim();
      if (cleanName && !cred.user.displayName) {
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
      }

      const profileData = await this.ensureUserProfile(cred.user, {
        displayName: cleanName || undefined,
        phoneNumber: cred.user.phoneNumber || this.pendingPhoneNumber || undefined,
        provider: 'phone',
        recordLogin: true,
      });

      this.phoneConfirmation = null;
      this.pendingPhoneNumber = null;
      this.clearRecaptcha();

      const idToken = await cred.user.getIdToken().catch(() => null);
      const appUser = mapFirebaseUserToAppUser(cred.user, profileData, 'phone');
      this.currentSession = {
        user: appUser,
        token: idToken,
        isAuthenticated: true,
        isInitializing: false,
      };
      this.notifyListeners();
      return appUser;
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'phone'));
    }
  }

  // 5. Real Firebase Password Reset Email
  public async sendPasswordReset(email: string): Promise<{ message: string }> {
    const emailErr = validateEmailAddress(email);
    if (emailErr) throw new Error(emailErr);

    try {
      await sendPasswordResetEmail(auth, email.trim());
      return {
        message: `Password reset instructions have been sent to ${email.trim()}. Check your inbox and spam folder.`,
      };
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'reset'));
    }
  }

  // 6. Resend Email Verification & Refresh Status
  public async resendVerificationEmail(): Promise<{ message: string }> {
    if (!auth.currentUser) {
      throw new Error('You must be signed in to verify your email address.');
    }
    try {
      await sendEmailVerification(auth.currentUser);
      return {
        message: `Verification email sent to ${auth.currentUser.email}.`,
      };
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'email'));
    }
  }

  public async refreshUserProfile(): Promise<AppUser | null> {
    if (!auth.currentUser) return null;
    await auth.currentUser.reload();
    const profileData = await this.ensureUserProfile(auth.currentUser);
    const idToken = await auth.currentUser.getIdToken(true).catch(() => null);
    const appUser = mapFirebaseUserToAppUser(auth.currentUser, profileData);
    this.currentSession = {
      user: appUser,
      token: idToken,
      isAuthenticated: true,
      isInitializing: false,
    };
    this.notifyListeners();
    return appUser;
  }

  // 7. Update Profile Name / Optional Phone in Firestore
  public async updateProfileDetails(params: { displayName: string; phoneNumber?: string }): Promise<AppUser> {
    if (!auth.currentUser) throw new Error('You must be signed in to update your profile.');
    const cleanName = clampString(params.displayName, 120);
    if (cleanName.length < 2) {
      throw new Error('Full name must be at least 2 characters.');
    }
    const cleanPhone = params.phoneNumber ? params.phoneNumber.replace(/[\s\-()]/g, '').trim() : '';
    if (cleanPhone) {
      const phoneErr = validatePhoneNumber(cleanPhone);
      if (phoneErr) throw new Error(phoneErr);
    }

    const uid = auth.currentUser.uid;
    const userPath = `users/${uid}`;
    const userRef = doc(db, 'users', uid);

    await updateProfile(auth.currentUser, { displayName: cleanName }).catch(() => {});

    try {
      await updateDoc(userRef, {
        displayName: cleanName,
        phoneNumber: clampString(cleanPhone, 32),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }

    const updated = await this.refreshUserProfile();
    if (!updated) throw new Error('Could not reload updated profile.');
    return updated;
  }

  // 8. Real Firebase Sign-Out
  public async signOut(): Promise<void> {
    this.clearRecaptcha();
    this.phoneConfirmation = null;
    this.pendingPhoneNumber = null;
    await firebaseSignOut(auth);
  }
}

export const authService = new AuthService();
