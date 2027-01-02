import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";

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

// Extra technical signals. Each one is a reason to look closer, never proof of fraud.
function extraWarnings(buffer, image, path, label) {
    const warnings = [];
    const extension = String(path).split(".").pop().toLowerCase().replace("jpg", "jpeg");
    if (image.valid && ["jpeg", "png", "gif", "webp"].includes(extension) && extension !== image.format) {
        warnings.push(`${label}: The file name says ${extension} but the content is ${image.format}.`);
    }
    const software = buffer.subarray(0, 65536).toString("latin1")
        .match(/Adobe Photoshop|GIMP |Canva|Snapseed|PicsArt|FaceApp/i);
    if (software) {
        warnings.push(`${label}: The file says it passed through editing software (${software[0].trim()}).`);
    }
    if (image.format === "jpeg" && image.width && buffer.length / (image.width * image.height) < 0.04) {
        warnings.push(`${label}: The image is very heavily compressed and details may be lost.`);
    }
    if (label === "Selfie" && image.format === "png") {
        warnings.push("Selfie: PNG is unusual for a camera photo and may be a screenshot.");
    }
    return warnings;
}

// Has another account already sent either of these exact files?
async function findReuse(request, hashes) {
    const { data: matches, error } = await supabaseAdmin
        .from("id_verification_reviews")
        .select("request_id")
        .neq("request_id", request.id)
        .or(["id_sha256", "selfie_sha256"]
            .flatMap(field => hashes.map(hash => `findings->>${field}.eq.${hash}`))
            .join(","))
        .limit(20);

    if (error) return "not_performed";
    if (!matches.length) return "none_found";

    const { data: others, error: othersError } = await supabaseAdmin
        .from("id_verifications")
        .select("user_id")
        .in("id", matches.map(match => match.request_id));

    if (othersError) return "not_performed";
    return others.some(other => other.user_id !== request.user_id)
        ? "used_by_another_account"
        : "none_found";
}

function buildAssessment(idImage, selfieImage, idBuffer, selfieBuffer, extra, reuse) {
    const findings = {
        checks: {
            government_id: idImage,
            selfie: selfieImage
        },
        identical_images:
            fingerprint(idBuffer) === fingerprint(selfieBuffer),
        id_sha256: fingerprint(idBuffer),
        selfie_sha256: fingerprint(selfieBuffer),
        duplicate_check: reuse,
        face_detection: "not_performed_by_server",
        manual_review_required: true,
        automated_identity_match: "not_performed",
        document_authenticity: "not_verified",
        liveness: "not_verified"
    };

    const warnings = [
        ...idImage.warnings.map(item => `ID: ${item}`),
        ...selfieImage.warnings.map(item => `Selfie: ${item}`),
        ...extra
    ];
    const reused = reuse === "used_by_another_account";
    if (reused) {
        warnings.push("The same file was already submitted by a different account.");
    }
    if (reuse === "not_performed") {
        warnings.push("The duplicate check could not run.");
    }

    let risk = "low";

    if (!idImage.valid || !selfieImage.valid || reused) {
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
    findings.classification =
        risk === "high" ? "high_risk"
            : !idImage.dimensions_available || !selfieImage.dimensions_available || reuse === "not_performed"
                ? "incomplete_assessment"
                : `${risk}_risk`;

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

const PAL_LOGO = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#000"/><path d="M100 26l62 24v46c0 42-27 66-62 80-35-14-62-38-62-80V50z" fill="none" stroke="#BF00FF" stroke-width="10"/><text x="100" y="118" font-family="Arial,sans-serif" font-size="46" font-weight="700" fill="#fff" text-anchor="middle">PAL</text></svg>');

// Creates PAL's own login-less account once. Nobody knows its password, so nobody can sign in as PAL.
async function setupPal(token, res) {
    // Ask the database as the signed-in person: the same founder check the rest of the app uses.
    const asUser = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { Authorization: `Bearer ${token}` } }
    });
    const team = await asUser.rpc("px_is_team");
    if (team.error) {
        console.error("PAL setup, founder check:", team.error.message);
        return res.status(500).json({ status: false, error: `Founder check failed: ${team.error.message}` });
    }
    if (team.data !== true) return res.status(403).json({ status: false, error: "Only the founder can do this." });

    const existing = await supabaseAdmin.from("px_system_accounts").select("user_id").eq("kind", "pal").maybeSingle();
    if (existing.error) return res.status(503).json({ status: false, error: "Run platform-8.sql in Supabase first." });
    if (existing.data) return res.status(200).json({ status: true, id: existing.data.user_id });

    const taken = await supabaseAdmin.from("profiles").select("id").ilike("username", "pal").maybeSingle();
    if (taken.data) return res.status(409).json({ status: false, error: "Another account already uses the username pal. Rename it, then try again." });

    const made = await supabaseAdmin.auth.admin.createUser({
        email: "pal@system.patriodx.invalid",
        password: `${randomUUID()}${randomUUID()}`,
        email_confirm: true,
        user_metadata: { username: "pal", display_name: "PAL" }
    });
    if (made.error) {
        console.error("PAL setup:", made.error.message);
        const wrongKey = [401, 403].includes(made.error.status);
        return res.status(500).json({ status: false, error: wrongKey
            ? "SUPABASE_SERVICE_ROLE_KEY in Vercel is not the secret (service_role) key. Replace it, then redeploy."
            : `Supabase would not create PAL's account: ${made.error.message}` });
    }
    const id = made.data.user.id;
    const profile = await supabaseAdmin.from("profiles").upsert({
        id, username: "pal", display_name: "PAL", avatar_url: PAL_LOGO,
        bio: "Official PATRIODX identity verification assistant."
    });
    const marked = profile.error ? profile : await supabaseAdmin.from("px_system_accounts").insert({ user_id: id, kind: "pal" });
    if (marked.error) {
        console.error("PAL setup:", marked.error.message);
        await supabaseAdmin.auth.admin.deleteUser(id);
        return res.status(500).json({ status: false, error: `PAL's profile could not be saved: ${marked.error.message}` });
    }
    return res.status(200).json({ status: true, id });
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

        if (req.body?.action === "setup-pal") return setupPal(token, res);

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

        const extra = [
            ...extraWarnings(idBuffer, idImage, request.id_path, "ID"),
            ...extraWarnings(selfieBuffer, selfieImage, request.selfie_path, "Selfie")
        ];
        const reuse = await findReuse(request, [fingerprint(idBuffer), fingerprint(selfieBuffer)]);

        const assessment = buildAssessment(
            idImage,
            selfieImage,
            idBuffer,
            selfieBuffer,
            extra,
            reuse
        );

        const { data: savedReview, error: saveError } =
            await supabaseAdmin.rpc("patriodx_complete_id_review", {
                p_request: request.id,
                p_risk_level: assessment.risk_level,
                p_findings: assessment.findings,
                p_summary: assessment.summary,
                p_engine_version: "patriodx-id-check-v2"
            });

        if (saveError) {
            throw saveError;
        }

        if (savedReview !== true) {
            throw new Error(
                "Assessment was not saved because the verification request is no longer pending or processing."
            );
        }
        // PAL turns down only what is certainly unusable. It never approves:
        // there is no face match, liveness or document check here.
        const reasons = [];
        for (const [name, image] of [["ID photo", idImage], ["selfie", selfieImage]]) {
            if (!image.valid) reasons.push(`The ${name} could not be opened. Send a JPG or PNG photo.`);
            else if (image.width && image.height && (image.width < 320 || image.height < 320)) {
                reasons.push(`The ${name} is too small to read (${image.width} x ${image.height}). Retake it closer and in good light.`);
            }
        }
        if (assessment.findings.identical_images) {
            reasons.push("The ID photo and the selfie are the same picture. Send a photo of your ID and a separate live selfie.");
        }
        let decision = "manual_review";
        if (reasons.length) {
            const { data: rejected, error: rejectError } = await supabaseAdmin.rpc("px_pal_reject", {
                p_request: request.id,
                p_reason: reasons.join(" ")
            });
            if (rejectError) console.error("PAL rejection was not saved:", rejectError);
            else if (rejected) decision = "rejected";
        }

        return res.status(200).json({
            status: true,
            request_id: request.id,
            decision,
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

