import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name')
  .max(60, 'Use at most 60 characters');

export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');

// Invitation tokens are 32 random bytes, base64url encoded
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This link is invalid');

export const signUpSchema = z.object({
  email: emailSchema,
  displayName: displayNameSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(PASSWORD_MAX_LENGTH),
});

export const emailOnlySchema = z.object({ email: emailSchema });
export const otpRequestSchema = z.object({ otp: otpSchema });
export const resetPasswordSchema = z.object({ otp: otpSchema, password: passwordSchema });
export const tokenRequestSchema = z.object({ token: tokenSchema });
export const updateProfileRequestSchema = z.object({ displayName: displayNameSchema });

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  // Signed in as a guest: no email, nothing sent, and the account lasts as long as its token
  guest: boolean;
  createdAt: string;
}

// Guests get an address on a reserved domain that can never receive mail
export const GUEST_EMAIL_DOMAIN = 'guest.leagueforge.invalid';
// Guests made before the rename keep their old address, and are still guests
const LEGACY_GUEST_DOMAIN = 'guest.hammerxi.invalid';
export const isGuestEmail = (email: string) =>
  email.endsWith(`@${GUEST_EMAIL_DOMAIN}`) || email.endsWith(`@${LEGACY_GUEST_DOMAIN}`);

export interface GuestSession {
  token: string;
  expiresAt: string;
}
