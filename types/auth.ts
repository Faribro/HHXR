export interface AuthError {
  code: 'VALIDATION_ERROR' | 'DUPLICATE_EMAIL' | 'DUPLICATE_PHONE' | 'INVALID_CREDENTIALS' | 'ACCOUNT_PENDING' | 'SERVER_ERROR'
  message: string
  field?: string
}

export interface AuthResponse<T = any> {
  success: boolean
  data?: T
  error?: AuthError
}

export const createAuthError = (code: AuthError['code'], message: string, field?: string): AuthError => ({
  code,
  message,
  field
})

export const AUTH_ERRORS = {
  DUPLICATE_EMAIL: 'Email is already registered',
  DUPLICATE_PHONE: 'Phone number is already registered', 
  INVALID_CREDENTIALS: 'Invalid email/phone or password',
  ACCOUNT_PENDING: 'Account pending State Program Manager approval',
  VALIDATION_ERROR: 'Please check your input and try again',
  SERVER_ERROR: 'Registration failed. Please try again later'
} as const