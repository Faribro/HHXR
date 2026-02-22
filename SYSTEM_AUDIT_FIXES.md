# HHXR TB SURVEILLANCE - CRITICAL SYSTEM FIXES
# Senior Engineer Analysis & Implementation Plan

## PHASE 1: AUTHENTICATION SYSTEM CONSOLIDATION

### 1.1 Unified Registration API
- Remove duplicate `/api/signup/route.ts`
- Consolidate all registration logic in `/actions/auth.ts`
- Add phone number support to auth system
- Implement proper role-based validation

### 1.2 Login System Fixes
- Remove role selection from login (should be from user profile)
- Add phone number authentication support
- Fix biometric authentication integration
- Implement proper session management

### 1.3 Database Schema Optimization
```sql
-- Add missing indexes
CREATE INDEX idx_user_phone ON "User"(phone);
CREATE INDEX idx_user_email ON "User"(email);
CREATE INDEX idx_otp_phone_expires ON "OTPCode"(phone, "expiresAt");

-- Add constraints
ALTER TABLE "User" ADD CONSTRAINT email_format CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$');
```

## PHASE 2: API STANDARDIZATION

### 2.1 Error Response Format
```typescript
interface APIResponse<T = any> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
  timestamp: string;
}
```

### 2.2 Validation Layer
- Centralize all validation schemas
- Implement middleware for request validation
- Add rate limiting for auth endpoints

## PHASE 3: SECURITY ENHANCEMENTS

### 3.1 Authentication Flow
1. Remove role selection from login
2. Implement proper JWT token validation
3. Add refresh token mechanism
4. Implement account lockout after failed attempts

### 3.2 Biometric Integration
- Fix WebAuthn implementation
- Add proper credential storage
- Implement fallback mechanisms

## PHASE 4: FRONTEND CONSISTENCY

### 4.1 Form Validation
- Unify validation between frontend and backend
- Implement proper error display
- Add loading states for all async operations

### 4.2 State Management
- Fix form state persistence
- Implement proper error boundaries
- Add retry mechanisms

## CRITICAL ISSUES TO FIX IMMEDIATELY:

1. **Login Role Selection**: Remove from login, get from user profile
2. **Phone Authentication**: Implement proper phone-based login
3. **Biometric Auth**: Fix WebAuthn integration
4. **API Consolidation**: Remove duplicate endpoints
5. **Database Indexes**: Add performance indexes
6. **Error Handling**: Standardize error responses
7. **Session Management**: Fix NextAuth integration
8. **Validation Consistency**: Align frontend/backend validation

## IMPLEMENTATION PRIORITY:
1. Fix authentication system (CRITICAL)
2. Consolidate APIs (HIGH)
3. Add database indexes (HIGH)
4. Implement proper error handling (MEDIUM)
5. Optimize frontend state management (MEDIUM)