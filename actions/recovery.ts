"use server";

import { prisma } from "@/lib/prisma";
import { sendOTPEmail } from "@/lib/communications/email";

import bcrypt from "bcryptjs";

export async function generateAndSendOTP(identifier: string) {
  try {
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: identifier }, { phone: identifier }]
      }
    })

    const otp = Math.floor(100000 + Math.random() * 900000).toString()
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000) // 10 minutes

    // Invalidate old OTPs for this identifier
    await prisma.oTPCode.updateMany({
      where: { identifier: identifier, used: false },
      data: { used: true }
    });

    await prisma.oTPCode.create({
      data: {
        identifier: identifier,
        userId: user?.id || null,
        code: otp,
        expiresAt,
        used: false
      }
    });

    // Check if identifier is email or phone
    const isEmail = identifier.includes('@');

    if (isEmail) {
      await sendOTPEmail(identifier, otp).catch((e) => console.error("Email failed to send:", e));
    } else {
      // In a real environment, this would call an SMS API (e.g., Twilio / MSG91)
      console.log(`[LIVE ACTION REQD] Send SMS to ${identifier} with code: ${otp}`);

      // For demo purposes, we'll also try to send it to the developer email if user exists
      if (user?.email) {
        await sendOTPEmail(user.email, otp).catch(() => { });
      }
    }

    console.log(`[OTP DISPATCHED] ${identifier} -> ${otp}`);

    return { success: true, message: 'Verification code dispatched.' }
  } catch (error) {
    console.error('OTP generation error:', error)
    return { success: false, error: 'Verification system error.' }
  }
}

export async function verifyAndResetPassword(identifier: string, otp: string, newPassword: string) {
  try {
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: identifier }, { phone: identifier }]
      }
    });

    if (!user) {
      return { success: false, error: "User not found." };
    }

    const validOTP = await prisma.oTPCode.findFirst({
      where: {
        userId: user.id,
        code: otp,
        used: false,
        expiresAt: { gt: new Date() }
      }
    });

    if (!validOTP) {
      return { success: false, error: "Invalid or expired OTP." };
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { password: hashedPassword }
      }),
      prisma.oTPCode.update({
        where: { id: validOTP.id },
        data: { used: true }
      })
    ]);

    return { success: true, message: "Password reset successful." };
  } catch (error) {
    console.error("Password reset error:", error);
    return { success: false, error: "Failed to reset password." };
  }
}

export async function verifyOTP(identifier: string, code: string) {
  try {
    const validOTP = await prisma.oTPCode.findFirst({
      where: {
        identifier: identifier,
        code: code,
        used: false,
        expiresAt: { gt: new Date() }
      }
    });

    if (!validOTP) {
      return { success: false, error: "Invalid or expired verification code." };
    }

    // Mark as used immediately to prevent replay attacks
    await prisma.oTPCode.update({
      where: { id: validOTP.id },
      data: { used: true }
    });

    return { success: true, message: "Identity verified." };
  } catch (error) {
    console.error("OTP verification error:", error);
    return { success: false, error: "Verification system malfunction." };
  }
}