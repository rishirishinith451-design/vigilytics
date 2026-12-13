import React, { useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Phone,
  User,
} from 'lucide-react';
import { AppUser } from '../types/auth';
import {
  authService,
  validateEmailAddress,
  validatePasswordPolicy,
} from '../services/authService';

type AuthMode = 'signin' | 'signup' | 'phone' | 'forgot';

interface AuthScreenProps {
  onAuthSuccess?: (user: AppUser) => void;
  embedded?: boolean;
}

const COUNTRY_CODES = [
  { code: '+91', label: '+91 (IN)' },
  { code: '+1', label: '+1 (US/CA)' },
  { code: '+44', label: '+44 (UK)' },
  { code: '+61', label: '+61 (AU)' },
  { code: '+971', label: '+971 (UAE)' },
  { code: '+65', label: '+65 (SG)' },
  { code: '+49', label: '+49 (DE)' },
  { code: '+33', label: '+33 (FR)' },
  { code: '+81', label: '+81 (JP)' },
];

function evaluatePasswordStrength(pw: string): { score: number; label: string } {
  if (!pw) return { score: 0, label: '' };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw)) score += 1;
  if (/[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 2) return { score, label: 'Weak' };
  if (score === 3) return { score, label: 'Fair' };
  if (score === 4) return { score, label: 'Strong' };
  return { score, label: 'Very strong' };
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthSuccess, embedded = false }) => {
  const recaptchaId = `vigilytics-recaptcha-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const [mode, setMode] = useState<AuthMode>('signin');

  // Sign In / Sign Up state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [optionalPhone, setOptionalPhone] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Phone OTP state
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [phoneFullName, setPhoneFullName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [sentPhoneDisplay, setSentPhoneDisplay] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Forgot Password state
  const [resetEmail, setResetEmail] = useState('');

  // Loading & feedback state
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    return () => {
      authService.clearRecaptcha();
    };
  }, []);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setSuccessMsg(null);
    if (next !== 'phone') {
      setOtpSent(false);
      setOtpCode('');
    }
  };

  const strength = evaluatePasswordStrength(password);
  const isBusy = busyAction !== null;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const emailErr = validateEmailAddress(email);
    if (emailErr) {
      setErrorMsg(emailErr);
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    setBusyAction('signin');
    try {
      const user = await authService.signInWithEmail(email, password, rememberMe);
      onAuthSuccess?.(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to sign in. Please verify your credentials.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    const emailErr = validateEmailAddress(email);
    if (emailErr) {
      setErrorMsg(emailErr);
      return;
    }
    const pwErr = validatePasswordPolicy(password);
    if (pwErr) {
      setErrorMsg(pwErr);
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setBusyAction('signup');
    try {
      const result = await authService.registerWithEmail({
        name: fullName,
        email,
        password,
        confirmPassword,
        phoneNumber: optionalPhone.trim() || undefined,
      });
      setSuccessMsg(
        result.verificationEmailSent
          ? 'Account created. A verification link has been sent to your email.'
          : 'Account created successfully.'
      );
      onAuthSuccess?.(result.user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not create account.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyAction('google');
    try {
      const user = await authService.signInWithGoogle();
      onAuthSuccess?.(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google sign-in failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const digits = phoneDigits.replace(/[^\d]/g, '');
    if (digits.length < 6) {
      setErrorMsg('Please enter a valid mobile number.');
      return;
    }
    const fullPhone = `${countryCode}${digits}`;

    setBusyAction('send-otp');
    try {
      const res = await authService.sendPhoneOtp(fullPhone, recaptchaId);
      setOtpSent(true);
      setSentPhoneDisplay(res.phoneNumber);
      setResendCooldown(60);
      setSuccessMsg(res.message);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not send SMS verification code.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    setBusyAction('verify-otp');
    try {
      const user = await authService.verifyPhoneOtp({
        code: otpCode,
        name: phoneFullName.trim() || undefined,
      });
      onAuthSuccess?.(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid verification code.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const emailErr = validateEmailAddress(resetEmail);
    if (emailErr) {
      setErrorMsg(emailErr);
      return;
    }

    setBusyAction('reset');
    try {
      const res = await authService.sendPasswordReset(resetEmail);
      setSuccessMsg(res.message);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not send password reset email.');
    } finally {
      setBusyAction(null);
    }
  };

  const content = (
    <div className="w-full max-w-[400px] mx-auto">
      {/* Minimal Monochrome Brand Identity */}
      <div className="text-center mb-7">
        <p className="text-lg font-semibold tracking-[0.22em] text-white uppercase">
          VIGILYTICS
        </p>
        <p className="text-xs text-zinc-500 mt-1 tracking-wide">Clinical Intelligence</p>
      </div>

      {/* Main Card */}
      <div className="rounded-2xl bg-[#111113] border border-zinc-800/90 p-6 sm:p-7 space-y-5 shadow-2xl">
        {/* Heading */}
        <div className="space-y-1">
          {(mode === 'phone' || mode === 'forgot') && (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to sign in</span>
            </button>
          )}
          <h1 className="text-lg font-semibold text-white tracking-tight">
            {mode === 'signin' && 'Sign in'}
            {mode === 'signup' && 'Create account'}
            {mode === 'phone' && 'Continue with Phone'}
            {mode === 'forgot' && 'Reset password'}
          </h1>
          <p className="text-xs text-zinc-500 leading-relaxed">
            {mode === 'signin' && 'Access your private clinical workspace, chats, and saved monographs.'}
            {mode === 'signup' && 'Create a secure account to sync your clinical data across devices.'}
            {mode === 'phone' && 'Verify your mobile number with a one-time SMS code.'}
            {mode === 'forgot' && 'Enter your account email and we will send a password reset link.'}
          </p>
        </div>

        {/* Inline Feedback Alerts */}
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 leading-relaxed"
          >
            <CheckCircle2 className="w-4 h-4 text-zinc-200 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* SIGN IN FORM */}
        {mode === 'signin' && (
          <form onSubmit={handleSignIn} className="space-y-3.5" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="auth-signin-email" className="block text-xs font-medium text-zinc-400">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signin-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@hospital.org"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none transition-colors"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-signin-password" className="block text-xs font-medium text-zinc-400">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    switchMode('forgot');
                  }}
                  className="text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer select-none pt-0.5">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-3.5 h-3.5 accent-white rounded cursor-pointer"
              />
              <span>Keep me signed in on this device</span>
            </label>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-2.5 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {busyAction === 'signin' && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Sign In</span>
            </button>
          </form>
        )}

        {/* SIGN UP FORM */}
        {mode === 'signup' && (
          <form onSubmit={handleSignUp} className="space-y-3" noValidate>
            <div className="space-y-1">
              <label htmlFor="auth-signup-name" className="block text-xs font-medium text-zinc-400">
                Full name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Ananya Rao"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none transition-colors"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-signup-email" className="block text-xs font-medium text-zinc-400">
                Email address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@hospital.org"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none transition-colors"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-signup-password" className="block text-xs font-medium text-zinc-400">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="8+ chars, upper, lower & number"
                  className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {password && (
                <div className="flex items-center justify-between pt-1">
                  <div className="flex gap-1 flex-1 mr-3">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1 flex-1 rounded-full transition-colors ${
                          strength.score >= step ? 'bg-zinc-200' : 'bg-zinc-800'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-mono text-zinc-400">{strength.label}</span>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-signup-confirm" className="block text-xs font-medium text-zinc-400">
                Confirm password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {confirmPassword && confirmPassword !== password && (
                <p className="text-[11px] text-zinc-400 pt-0.5">Passwords do not match.</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-signup-phone" className="block text-xs font-medium text-zinc-400">
                Phone number <span className="text-zinc-600">(optional)</span>
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-signup-phone"
                  type="tel"
                  autoComplete="tel"
                  value={optionalPhone}
                  onChange={(e) => setOptionalPhone(e.target.value)}
                  placeholder="+919876543210"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-2.5 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer mt-1"
            >
              {busyAction === 'signup' && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Create Account</span>
            </button>
          </form>
        )}

        {/* PHONE SMS OTP FORM */}
        {mode === 'phone' && (
          <div className="space-y-3.5">
            {!otpSent ? (
              <form onSubmit={handleSendOtp} className="space-y-3.5" noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="auth-phone-digits" className="block text-xs font-medium text-zinc-400">
                    Mobile number
                  </label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Country code"
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="w-28 px-2.5 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-xs text-white focus:border-zinc-500 focus:outline-none"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <div className="relative flex-1">
                      <Phone className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-phone-digits"
                        type="tel"
                        inputMode="tel"
                        required
                        value={phoneDigits}
                        onChange={(e) => setPhoneDigits(e.target.value)}
                        placeholder="9876543210"
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full py-2.5 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busyAction === 'send-otp' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Send OTP</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3.5" noValidate>
                <p className="text-xs text-zinc-400">
                  Enter the 6-digit SMS code sent to{' '}
                  <span className="font-mono text-zinc-200">{sentPhoneDisplay}</span>.
                </p>

                <div className="space-y-1.5">
                  <label htmlFor="auth-phone-otp" className="block text-xs font-medium text-zinc-400">
                    Verification code
                  </label>
                  <input
                    id="auth-phone-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-center text-base font-mono tracking-[0.4em] text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auth-phone-name" className="block text-xs font-medium text-zinc-400">
                    Full name <span className="text-zinc-600">(optional for new accounts)</span>
                  </label>
                  <input
                    id="auth-phone-name"
                    type="text"
                    value={phoneFullName}
                    onChange={(e) => setPhoneFullName(e.target.value)}
                    placeholder="Your name"
                    className="w-full px-3 py-2 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isBusy || otpCode.length !== 6}
                  className="w-full py-2.5 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busyAction === 'verify-otp' && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Verify & Sign In</span>
                </button>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || isBusy}
                    onClick={() => handleSendOtp()}
                    className="text-zinc-300 hover:text-white disabled:text-zinc-600 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : 'Resend OTP'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpCode('');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    Change number
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* FORGOT PASSWORD FORM */}
        {mode === 'forgot' && (
          <form onSubmit={handlePasswordReset} className="space-y-3.5" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="auth-reset-email" className="block text-xs font-medium text-zinc-400">
                Registered email address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-reset-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="name@hospital.org"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#09090b] border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-2.5 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {busyAction === 'reset' && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Send Reset Link</span>
            </button>
          </form>
        )}

        {/* Provider Actions (Sign In & Sign Up views) */}
        {(mode === 'signin' || mode === 'signup') && (
          <>
            <div className="relative flex items-center py-0.5">
              <div className="flex-1 border-t border-zinc-800" />
              <span className="px-3 text-[11px] text-zinc-500 uppercase tracking-wider">or</span>
              <div className="flex-1 border-t border-zinc-800" />
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isBusy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#09090b] hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 disabled:opacity-50 text-sm font-medium text-zinc-100 transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
              >
                {busyAction === 'google' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.24-.94 2.29-1.99 2.99v2.48h3.22c1.89-1.74 2.98-4.3 2.98-7.35 0-.71-.06-1.4-.3-2.1z"
                    />
                    <path
                      fill="currentColor"
                      d="M12.17 22c2.7 0 4.96-.9 6.62-2.45l-3.22-2.48c-.89.6-2.04.96-3.4.96-2.61 0-4.83-1.76-5.62-4.13H3.22v2.56C4.87 19.75 8.26 22 12.17 22z"
                    />
                    <path
                      fill="currentColor"
                      d="M6.55 13.9a5.9 5.9 0 0 1 0-3.8V7.54H3.22a9.99 9.99 0 0 0 0 8.92l3.33-2.56z"
                    />
                    <path
                      fill="currentColor"
                      d="M12.17 5.97c1.47 0 2.79.51 3.83 1.5l2.87-2.87C17.13 2.98 14.87 2 12.17 2 8.26 2 4.87 4.25 3.22 7.54l3.33 2.56c.79-2.37 3.01-4.13 5.62-4.13z"
                    />
                  </svg>
                )}
                <span>Continue with Google</span>
              </button>

              <button
                type="button"
                onClick={() => switchMode('phone')}
                disabled={isBusy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#09090b] hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 disabled:opacity-50 text-sm font-medium text-zinc-100 transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <Phone className="w-4 h-4 text-zinc-400" />
                <span>Continue with Phone</span>
              </button>
            </div>

            <div className="pt-2 text-center text-xs text-zinc-500">
              {mode === 'signin' ? (
                <>
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="text-zinc-200 hover:text-white font-medium underline underline-offset-4 cursor-pointer"
                  >
                    Create account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="text-zinc-200 hover:text-white font-medium underline underline-offset-4 cursor-pointer"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Invisible reCAPTCHA mount node for Firebase Phone Authentication */}
      <div id={recaptchaId} className="sr-only" aria-hidden="true" />
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div className="min-h-dvh w-screen bg-[#09090b] text-zinc-100 flex items-center justify-center px-4 py-10 overflow-y-auto">
      {content}
    </div>
  );
};

export default AuthScreen;
