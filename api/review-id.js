import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const BUCKET = "id-verifications";

const supabaseAdmin = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false
        }
    }
);

function identifyImage(buffer) {
    if (buffer.length < 12) {
        return { valid: false, format: "unknown" };
    }

    // PNG
    if (
        buffer.subarray(0, 8).equals(
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
        )
    ) {
        if (buffer.length < 24) {
            return { valid: false, format: "png" };
        }

        return {
            valid: true,
            format: "png",
            width: buffer.readUInt32BE(16),
            height: buffer.readUInt32BE(20)
        };
    }

    // JPEG
    if (buffer[0] === 0xff && buffer[1] === 0xd8) {
        let offset = 2;

        while (offset + 4 < buffer.length) {
            if (buffer[offset] !== 0xff) {
                offset++;
                continue;
            }

            const marker = buffer[offset + 1];
            offset += 2;

            if (
                marker === 0xd8 ||
                marker === 0xd9 ||
                marker === 0x01 ||
                (marker >= 0xd0 && marker <= 0xd7)
            ) {
                continue;
            }

            if (offset + 2 > buffer.length) break;

            const length = buffer.readUInt16BE(offset);

            if (length < 2 || offset + length > buffer.length) {
                break;
            }

            const isFrame =
                [
                    0xc0, 0xc1, 0xc2, 0xc3,
                    0xc5, 0xc6, 0xc7,
                    0xc9, 0xca, 0xcb,
                    0xcd, 0xce, 0xcf
                ].includes(marker);

            if (isFrame && length >= 7) {
                return {
                    valid: true,
                    format: "jpeg",
                    height: buffer.readUInt16BE(offset + 3),
                    width: buffer.readUInt16BE(offset + 5)
                };
            }

            offset += length;
        }

        return { valid: false, format: "jpeg" };
    }

    // GIF
    if (
        buffer.subarray(0, 6).toString("ascii") === "GIF87a" ||
        buffer.subarray(0, 6).toString("ascii") === "GIF89a"
    ) {
        return {
            valid: true,
            format: "gif",
            width: buffer.readUInt16LE(6),
            height: buffer.readUInt16LE(8)
        };
    }

    // WebP
    if (
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
        const chunk = buffer.subarray(12, 16).toString("ascii");

        if (chunk === "VP8X" && buffer.length >= 30) {
            return {
                valid: true,
                format: "webp",
                width: 1 + buffer.readUIntLE(24, 3),
                height: 1 + buffer.readUIntLE(27, 3)
            };
        }

        if (chunk === "VP8 " && buffer.length >= 30) {
            return {
                valid: true,
                format: "webp",
                width: buffer.readUInt16LE(26) & 0x3fff,
                height: buffer.readUInt16LE(28) & 0x3fff
            };
        }

        if (chunk === "VP8L" && buffer.length >= 25) {
            const bits = buffer.readUInt32LE(21);

            return {
                valid: true,
                format: "webp",
                width: (bits & 0x3fff) + 1,
                height: ((bits >> 14) & 0x3fff) + 1
            };
        }

        return { valid: false, format: "webp" };
    }

    // HEIC / HEIF / AVIF container signature.
    if (
        buffer.subarray(4, 8).toString("ascii") === "ftyp"
    ) {
        const brand = buffer.subarray(8, 12).toString("ascii");

        if (
            ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "avif", "avis"]
                .includes(brand)
        ) {
            return {
                valid: true,
                format: brand,
                dimensionsAvailable: false
            };
        }
    }

    return { valid: false, format: "unknown" };
}

function assessImage(buffer, label) {
    const image = identifyImage(buffer);

    const result = {
        file: label,
        valid: image.valid,
        format: image.format,
        size_bytes: buffer.length,
        dimensions_available: false,
        width: null,
        height: null,
        warnings: []
    };

    if (!image.valid) {
        result.warnings.push("Image format is invalid or unsupported.");
        return result;
    }

    if (image.width && image.height) {
        result.dimensions_available = true;
        result.width = image.width;
        result.height = image.height;

        const pixels = image.width * image.height;

        if (
            image.width < 320 ||
            image.height < 320 ||
            pixels < 150000
        ) {
            result.warnings.push(
                "Image resolution may be too low for reliable inspection."
            );
        }

        if (pixels > 40000000) {
            result.warnings.push(
                "Image dimensions are unusually large."
            );
        }
    } else {
        result.warnings.push(
            "Image dimensions could not be inspected by this version."
        );
    }

    if (image.format === "gif") {
        result.warnings.push(
            "Animated image format requires manual inspection."
        );
    }

    return result;
}

function fingerprint(buffer) {
    return createHash("sha256").update(buffer).digest("hex");
}

function buildAssessment(idImage, selfieImage, idBuffer, selfieBuffer) {
    const findings = {
        checks: {
            government_id: idImage,
            selfie: selfieImage
        },
        identical_images:
            fingerprint(idBuffer) === fingerprint(selfieBuffer),
        automated_identity_match: "not_performed",
        document_authenticity: "not_verified",
        liveness: "not_verified"
    };

    const warnings = [
        ...idImage.warnings.map(item => `ID: ${item}`),
        ...selfieImage.warnings.map(item => `Selfie: ${item}`)
    ];

    let risk = "low";

    if (!idImage.valid || !selfieImage.valid) {
        risk = "high";
    } else if (
        warnings.length > 0 ||
        !idImage.dimensions_available ||
        !selfieImage.dimensions_available ||
        findings.identical_images
    ) {
        risk = "medium";
    }

    if (findings.identical_images) {
        warnings.push(
            "The uploaded ID image and selfie are identical."
        );
    }

    findings.warnings = warnings;

    return {
        risk_level: risk,
        findings,
        summary:
            risk === "high"
                ? "Technical evidence problems were detected. Manual inspection is required. This is not a finding of identity fraud."
                : risk === "medium"
                    ? "Some evidence checks require additional manual inspection. No identity match or liveness test was performed."
                    : "Basic file integrity checks passed. Identity, liveness and document authenticity still require human review."
    };
}

export default async function handler(req, res) {
    const allowedOrigins = new Set([
        "https://businessos-wine-eight.vercel.app",
        "https://localhost",
        "capacitor://localhost"
    ]);

    const origin = req.headers.origin || "";

    res.setHeader("Vary", "Origin");

    if (origin && !allowedOrigins.has(origin)) {
        return res.status(403).json({
            status: false,
            error: "Origin not allowed."
        });
    }

    if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
    }

    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");

    if (req.method === "OPTIONS") {
        return res.status(204).end();
    }

    if (req.method !== "POST") {
        return res.status(405).json({
            status: false,
            error: "Method not allowed."
        });
    }

    if (
        !process.env.SUPABASE_URL ||
        !process.env.SUPABASE_SERVICE_ROLE_KEY
    ) {
        return res.status(503).json({
            status: false,
            error: "Identity assessment service is unavailable."
        });
    }

    let claimedRequestId = null;
    let processingClaimed = false;

    try {
        const authorization = req.headers.authorization || "";

        const token = authorization.startsWith("Bearer ")
            ? authorization.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                status: false,
                error: "Authentication is required."
            });
        }

        const {
            data: { user },
            error: authError
        } = await supabaseAdmin.auth.getUser(token);

        if (authError || !user) {
            return res.status(401).json({
                status: false,
                error: "Your session is invalid or expired."
            });
        }

        const requestId = req.body?.request_id;

        if (
            typeof requestId !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
        ) {
            return res.status(400).json({
                status: false,
                error: "A valid verification request ID is required."
            });
        }

        const { data: request, error: requestError } =
            await supabaseAdmin
                .from("id_verifications")
                .select("id, user_id, id_path, selfie_path, status")
                .eq("id", requestId)
                .maybeSingle();

        if (requestError || !request) {
            return res.status(404).json({
                status: false,
                error: "Verification request not found."
            });
        }

        const { data: profile, error: profileError } =
            await supabaseAdmin
                .from("profiles")
                .select("is_owner")
                .eq("id", user.id)
                .maybeSingle();

        if (profileError) {
            throw profileError;
        }

        const isFounder = profile?.is_owner === true;
        const isApplicant = request.user_id === user.id;

        if (!isFounder && !isApplicant) {
            return res.status(403).json({
                status: false,
                error: "You are not allowed to inspect this request."
            });
        }

        if (request.status !== "pending") {
            return res.status(409).json({
                status: false,
                error: "Only pending requests can be assessed."
            });
        }

        const idFilenamePattern = /^\d+-id\.[a-z0-9]{1,5}$/;
        const selfieFilenamePattern = /^\d+-selfie\.[a-z0-9]{1,5}$/;

        const idPathParts = typeof request.id_path === "string"
            ? request.id_path.split("/")
            : [];

        const selfiePathParts = typeof request.selfie_path === "string"
            ? request.selfie_path.split("/")
            : [];

        if (
            idPathParts.length !== 2 ||
            selfiePathParts.length !== 2 ||
            idPathParts[0] !== request.user_id ||
            selfiePathParts[0] !== request.user_id ||
            !idFilenamePattern.test(idPathParts[1]) ||
            !selfieFilenamePattern.test(selfiePathParts[1])
        ) {
            return res.status(400).json({
                status: false,
                error: "Evidence storage paths failed validation."
            });
        }

        // Claim the assessment through the database-controlled lock.
        const { data: claim, error: claimError } =
            await supabaseAdmin.rpc("patriodx_claim_id_review", {
                p_request: request.id,
                p_actor: user.id
            });

        if (claimError) {
            throw claimError;
        }

        if (!claim?.claimed) {
            if (claim?.status === "completed") {
                return res.status(200).json({
                    status: true,
                    request_id: request.id,
                    existing: true,
                    assessment: {
                        risk_level: claim.risk_level,
                        findings: claim.findings,
                        summary: claim.summary
                    }
                });
            }

            if (claim?.status === "processing") {
                return res.status(202).json({
                    status: true,
                    processing: true,
                    message: "The assessment is already in progress."
                });
            }

            return res.status(409).json({
                status: false,
                processing_status: claim?.status || "unavailable",
                error: claim?.reason ||
                    "This assessment cannot be started. Founder review may be required."
            });
        }

        claimedRequestId = request.id;
        processingClaimed = true;

        const [idResult, selfieResult] = await Promise.all([
            supabaseAdmin.storage
                .from(BUCKET)
                .download(request.id_path),

            supabaseAdmin.storage
                .from(BUCKET)
                .download(request.selfie_path)
        ]);

        if (idResult.error || selfieResult.error) {
            throw new Error("Could not securely retrieve both evidence images.");
        }

        if (
            !idResult.data ||
            !selfieResult.data ||
            idResult.data.size === 0 ||
            selfieResult.data.size === 0 ||
            idResult.data.size > MAX_FILE_SIZE ||
            selfieResult.data.size > MAX_FILE_SIZE
        ) {
            throw new Error("Evidence files are empty or exceed the allowed size.");
        }

        const [idBuffer, selfieBuffer] = await Promise.all([
            idResult.data.arrayBuffer(),
            selfieResult.data.arrayBuffer()
        ]).then(results => results.map(item => Buffer.from(item)));

        if (
            idBuffer.length === 0 ||
            selfieBuffer.length === 0 ||
            idBuffer.length > MAX_FILE_SIZE ||
            selfieBuffer.length > MAX_FILE_SIZE
        ) {
            throw new Error("Evidence files are empty or exceed the allowed size.");
        }

        const idImage = assessImage(idBuffer, "government_id");
        const selfieImage = assessImage(selfieBuffer, "selfie");

        const assessment = buildAssessment(
            idImage,
            selfieImage,
            idBuffer,
            selfieBuffer
        );

        const { data: savedReview, error: saveError } =
            await supabaseAdmin.rpc("patriodx_complete_id_review", {
                p_request: request.id,
                p_risk_level: assessment.risk_level,
                p_findings: assessment.findings,
                p_summary: assessment.summary,
                p_engine_version: "patriodx-id-check-v1"
            });

        if (saveError) {
            throw saveError;
        }

        if (savedReview !== true) {
            throw new Error(
                "Assessment was not saved because the verification request is no longer pending or processing."
            );
        }
        return res.status(200).json({
            status: true,
            request_id: request.id,
            assessment
        });

    } catch (error) {
        console.error("PATRIODX ID assessment error:", error);

        if (processingClaimed && claimedRequestId) {
            try {
                const { error: recoveryError } =
                    await supabaseAdmin
                        .from("id_verification_reviews")
                        .update({
                            processing_status: "failed",
                            summary: "Automated assessment failed. Manual review is still available.",
                            updated_at: new Date().toISOString(),
                            processed_at: null
                        })
                        .eq("request_id", claimedRequestId)
                        .eq("processing_status", "processing");

                if (recoveryError) {
                    console.error(
                        "PATRIODX ID assessment recovery error:",
                        recoveryError
                    );
                }
            } catch (recoveryError) {
                console.error(
                    "PATRIODX ID assessment recovery error:",
                    recoveryError
                );
            }
        }

        return res.status(500).json({
            status: false,
            error: "The identity assessment could not be completed. Manual review is still available."
        });
    }
}

