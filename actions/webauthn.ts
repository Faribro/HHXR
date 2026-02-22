"use server";

import {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { prisma } from "@/lib/prisma";
import { Buffer } from "buffer";

// The Relying Party (RP) is this application
const rpName = "Alliance OS";
const rpID = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL).hostname : "localhost";
const origin = process.env.NEXTAUTH_URL || "http://localhost:3000";

/**
 * Registration: Step 1 - Generate Options
 */
export async function getRegistrationOptions(userId: string) {
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { authenticators: true },
        });

        if (!user) throw new Error("User not found");

        const options = await generateRegistrationOptions({
            rpName,
            rpID,
            userID: user.id,
            userName: user.email,
            userDisplayName: user.name,
            // Don't allow users to register a device they've already registered
            excludeCredentials: user.authenticators.map((auth) => ({
                id: Buffer.from(auth.credentialID, 'base64'),
                type: "public-key",
                transports: auth.transports as AuthenticatorTransport[],
            })),
            authenticatorSelection: {
                residentKey: "preferred",
                userVerification: "preferred",
                authenticatorAttachment: "platform", // Force native biometrics (FaceID/Fingerprint)
            },
        });

        // Store the challenge in the user's record or a temporary session
        // For simplicity in this demo, we'll store it in a temporary meta-field or just return it
        // WebAuthn requires the challenge to be verified later.

        return { success: true, options };
    } catch (error: any) {
        console.error("Registration Options Error:", error);
        return { success: false, error: error.message };
    }
}

/**
 * Registration: Step 2 - Verify Response
 */
export async function verifyRegistration(userId: string, body: any, expectedChallenge: string) {
    try {
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) throw new Error("User not found");

        const verification = await verifyRegistrationResponse({
            response: body,
            expectedChallenge,
            expectedOrigin: origin,
            expectedRPID: rpID,
        });

        if (verification.verified && verification.registrationInfo) {
            const { credentialPublicKey, credentialID, counter } = verification.registrationInfo;

            // Persist the new authenticator
            await prisma.authenticator.create({
                data: {
                    userId: user.id,
                    credentialID: Buffer.from(credentialID).toString('base64'),
                    credentialPublicKey: Buffer.from(credentialPublicKey),
                    counter: BigInt(counter),
                    credentialDeviceType: verification.registrationInfo.credentialDeviceType,
                    credentialBackedUp: verification.registrationInfo.credentialBackedUp,
                    transports: body.response.transports || [],
                },
            });

            return { success: true };
        }

        return { success: false, error: "Verification failed" };
    } catch (error: any) {
        console.error("Registration Verification Error:", error);
        return { success: false, error: error.message };
    }
}

/**
 * Authentication: Step 1 - Generate Options
 */
export async function getAuthenticationOptions(identifier: string) {
    try {
        const user = await prisma.user.findFirst({
            where: {
                OR: [{ email: identifier }, { phone: identifier }]
            },
            include: { authenticators: true }
        });

        if (!user || user.authenticators.length === 0) {
            throw new Error("No biometric credentials registered for this user.");
        }

        const options = await generateAuthenticationOptions({
            rpID,
            allowCredentials: user.authenticators.map((auth) => ({
                id: Buffer.from(auth.credentialID, 'base64'),
                type: "public-key",
                transports: auth.transports as AuthenticatorTransport[],
            })),
            userVerification: "preferred",
        });

        return { success: true, options, userId: user.id };
    } catch (error: any) {
        console.error("Authentication Options Error:", error);
        return { success: false, error: error.message };
    }
}

/**
 * Authentication: Step 2 - Verify Response
 */
export async function verifyAuthentication(userId: string, body: any, expectedChallenge: string) {
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { authenticators: true }
        });

        if (!user) throw new Error("User not found");

        const dbAuthenticator = user.authenticators.find(
            (auth) => auth.credentialID === body.id
        );

        if (!dbAuthenticator) throw new Error("Authenticator not found");

        const verification = await verifyAuthenticationResponse({
            response: body,
            expectedChallenge,
            expectedOrigin: origin,
            expectedRPID: rpID,
            authenticator: {
                credentialID: Buffer.from(dbAuthenticator.credentialID, 'base64'),
                credentialPublicKey: dbAuthenticator.credentialPublicKey,
                counter: Number(dbAuthenticator.counter),
            },
        });

        if (verification.verified) {
            // Update counter
            await prisma.authenticator.update({
                where: { id: dbAuthenticator.id },
                data: { counter: BigInt(verification.authenticationInfo.newCounter) },
            });

            return { success: true };
        }

        return { success: false, error: "Biometric validation failed" };
    } catch (error: any) {
        console.error("Authentication Verification Error:", error);
        return { success: false, error: error.message };
    }
}
