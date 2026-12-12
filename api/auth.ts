import { apiClient } from './client';

// Login-sync and logout run while a cold Render instance is waking up, so they
// get a much longer ceiling than regular screen data requests.
const AUTH_BOOTSTRAP_TIMEOUT_MS = 60000;

export async function syncLoginApi() {
  return apiClient(
    '/auth/login-sync',
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    { timeoutMs: AUTH_BOOTSTRAP_TIMEOUT_MS }
  );
}

export async function changePasswordApi(newPassword: string, currentPassword?: string) {
  return apiClient('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ newPassword, currentPassword }),
  });
}

export async function logoutApi() {
  return apiClient(
    '/auth/logout',
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    { timeoutMs: AUTH_BOOTSTRAP_TIMEOUT_MS }
  );
}

// ── Email verification (Phase 2) ────────────────────────────────────────────

export interface VerifyEmailStatus {
  verified: boolean;
  email: string;
}

export async function verifyEmailStatusApi(): Promise<VerifyEmailStatus> {
  return apiClient('/auth/verify-email/status', { method: 'GET' });
}

export async function verifyEmailOtpApi(code: string): Promise<{ verified: boolean; email: string }> {
  return apiClient('/auth/verify-email/verify', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export interface ResendVerificationEmail {
  sent: boolean;
  alreadyVerified?: boolean;
  // Present only when the server has no SES credentials (local/dev): the
  // freshly minted 6-digit code, so the flow can be completed without email.
  devCode?: string;
}

export async function resendVerificationEmailApi(): Promise<ResendVerificationEmail> {
  return apiClient('/auth/verify-email/resend', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

// ── Forgot Password (OTP — no links) ────────────────────────────────────────

export interface ForgotPasswordResponse {
  sent: boolean;
  // Present only when the server is in dev/no-SES mode: the 6-digit code, so
  // the flow can be completed without email delivery.
  devCode?: string;
}

export async function forgotPasswordApi(email: string): Promise<ForgotPasswordResponse> {
  return apiClient<ForgotPasswordResponse>('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export interface ResetPasswordRequest {
  email: string;
  code: string;
  newPassword: string;
}

export interface ResetPasswordResponse {
  success: boolean;
  message: string;
}

export async function resetPasswordApi(data: ResetPasswordRequest): Promise<ResetPasswordResponse> {
  return apiClient<ResetPasswordResponse>('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}
