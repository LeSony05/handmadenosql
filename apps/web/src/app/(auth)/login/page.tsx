'use client';

import React, { useEffect, useState } from 'react';
import { ForgotPasswordInputSchema, type AuthSession } from '@handmade/shared-types';
import { getGuestSessionId, getMemberSession, safeReturnPath, saveMemberSession } from '../../../features/commerce/storefront-session';
import { AuthShell } from '../../../features/commerce/auth-shell';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

function returnPath() {
  return safeReturnPath(new URLSearchParams(window.location.search).get('next')) ?? '/products';
}

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginMode, setLoginMode] = useState<'password' | 'email'>('password');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [returnTo, setReturnTo] = useState('/products');

  useEffect(() => {
    const next = returnPath();
    setReturnTo(next);
    if (getMemberSession()?.user.role === 'customer') window.location.replace(next);
  }, []);

  async function completeLogin(result: AuthSession) {
    if (result.user.role !== 'customer') {
      setError('Vui lòng đăng nhập bằng tài khoản khách hàng.');
      return;
    }
    const guestSessionId = getGuestSessionId();
    if (/^[a-f0-9]{64}$/.test(guestSessionId)) {
      await fetch(`${API_BASE}/carts/merge`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${result.accessToken}` },
        body: JSON.stringify({ guestSessionId }),
      }).catch(() => null);
    }
    saveMemberSession(result);
    window.location.assign(returnPath());
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginMode === 'email' && !challengeId) {
      await requestEmailCode();
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE}/auth/${loginMode === 'email' ? 'login/email/verify' : 'login'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginMode === 'email' ? { email, challengeId, code } : { email, password }),
      });
      const result = await response.json() as AuthSession & { message?: string | string[] };
      if (!response.ok || !result.accessToken || !result.user) {
        setError(Array.isArray(result.message) ? result.message.join(', ') : result.message ??
          (loginMode === 'email' ? 'Mã đăng nhập không đúng hoặc đã hết hạn.' : 'Email hoặc mật khẩu không đúng.'));
        return;
      }
      await completeLogin(result);
    } catch {
      setError('Chưa thể kết nối để đăng nhập. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  }

  async function requestEmailCode() {
    const input = ForgotPasswordInputSchema.safeParse({ email });
    if (!input.success) { setError('Nhập email hợp lệ để nhận mã đăng nhập.'); return; }
    if (sendingCode) return;
    setSendingCode(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`${API_BASE}/auth/login/email/request`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      });
      const result = await response.json() as { challengeId?: string; message?: string | string[] };
      if (!response.ok || !result.challengeId) {
        setError(Array.isArray(result.message) ? result.message.join(', ') : result.message ?? 'Chưa gửi được mã đăng nhập.');
        return;
      }
      setChallengeId(result.challengeId);
      setCode('');
      setNotice('Nếu email thuộc tài khoản khách hàng, mã 6 số đã được gửi. Mã có hiệu lực 10 phút.');
    } catch {
      setError('Chưa thể kết nối để gửi mã. Vui lòng thử lại.');
    } finally {
      setSendingCode(false);
    }
  }

  async function requestPasswordReset() {
    const input = ForgotPasswordInputSchema.safeParse({ email });
    if (!input.success) {
      setError('Nhập email hợp lệ để nhận liên kết đặt lại mật khẩu.');
      return;
    }
    setError('');
    try {
      const response = await fetch(`${API_BASE}/auth/forgot-password`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      });
      setNotice(response.ok ? 'Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi.' : 'Vui lòng chờ rồi thử lại.');
    } catch {
      setError('Chưa thể kết nối. Vui lòng thử lại.');
    }
  }

  return (
    <AuthShell mode="login" loginMode={loginMode} emailCodeSent={Boolean(challengeId)}>
      <form className="auth-fields" onSubmit={handleSubmit}>
        <label>Email
          <input id="login-email" name="email" type="email" inputMode="email" autoComplete="email"
            autoCapitalize="none" spellCheck={false} required placeholder="ban@example.com" value={email}
            onChange={(event) => { setEmail(event.target.value); setChallengeId(''); setCode(''); setNotice(''); }} />
        </label>
        {loginMode === 'password' ? <div className="auth-password-field">
          <label htmlFor="login-password">Mật khẩu</label>
          <div className="auth-password-input">
            <input id="login-password" name="password" type={showPassword ? 'text' : 'password'}
              autoComplete="current-password" required placeholder="Nhập mật khẩu" value={password}
              onChange={(event) => setPassword(event.target.value)} />
            <button type="button" aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
                <circle cx="12" cy="12" r="2.5" />
                {showPassword ? <path d="M3 21 21 3" /> : null}
              </svg>
            </button>
          </div>
        </div> : challengeId ? <label htmlFor="login-code">Mã 6 số
          <input id="login-code" name="code" inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6}" maxLength={6} required placeholder="Nhập mã từ email" value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label> : null}
        {loginMode === 'password' && <p className="auth-form-help"><button type="button" onClick={() => void requestPasswordReset()}>Quên mật khẩu?</button></p>}
        {error && <p className="auth-form-error" role="alert">{error}</p>}
        {notice && <p role="status" className="auth-form-help">{notice}</p>}
        <button className="btn btn-primary" type="submit" disabled={submitting || sendingCode}>
          {sendingCode ? 'Đang gửi mã...' : submitting ? 'Đang đăng nhập...' : loginMode === 'password' ? 'Đăng nhập' : challengeId ? 'Xác nhận mã và đăng nhập' : 'Gửi mã đăng nhập'}
        </button>
      </form>
      {loginMode === 'password' ? <div className="auth-login-alternative">
        <span>Hoặc</span>
        <button type="button" className="btn btn-outline" onClick={() => { setLoginMode('email'); setError(''); setNotice(''); }}>Đăng nhập bằng email</button>
      </div> : challengeId ? <div className="auth-login-alternative">
        <button type="button" className="btn btn-outline" onClick={() => void requestEmailCode()} disabled={sendingCode}>
          {sendingCode ? 'Đang gửi mã...' : 'Gửi lại mã email'}
        </button>
      </div> : null}
      {loginMode === 'email' && <button type="button" className="auth-login-switch auth-login-back" disabled={sendingCode || submitting} onClick={() => {
        setLoginMode('password'); setChallengeId(''); setCode(''); setError(''); setNotice('');
      }}>← Đăng nhập bằng mật khẩu</button>}
      <p className="auth-form-switch">
        Chưa có tài khoản? <a href={`/register?next=${encodeURIComponent(returnTo)}`}>Đăng ký</a>
      </p>
    </AuthShell>
  );
}
