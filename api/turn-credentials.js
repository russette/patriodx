import { createClient } from "@supabase/supabase-js";

export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization"
    );

    if (req.method === "OPTIONS") {
        return res.status(204).end();
    }

    if (req.method !== "POST") {
        return res.status(405).json({
            status: false,
            error: "Method not allowed"
        });
    }

    try {
        // Authenticate the signed-in PATRIODX user.
        const authorization = req.headers.authorization || "";

        if (!authorization.startsWith("Bearer ")) {
            return res.status(401).json({
                status: false,
                error: "Authentication required."
            });
        }

        const accessToken = authorization.slice(7);

        const supabaseUrl = process.env.SUPABASE_URL;
        const serviceRoleKey =
            process.env.SUPABASE_SERVICE_ROLE_KEY;
        const turnixApiToken =
            process.env.TURNIX_API_TOKEN;

        if (
            !supabaseUrl ||
            !serviceRoleKey ||
            !turnixApiToken
        ) {
            console.error(
                "PATRIODX TURN credentials environment is incomplete."
            );

            return res.status(500).json({
                status: false,
                error: "Call connection service is not configured."
            });
        }

        const supabase = createClient(
            supabaseUrl,
            serviceRoleKey,
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false
                }
            }
        );

        const {
            data: userData,
            error: userError
        } = await supabase.auth.getUser(accessToken);

        const user = userData?.user;

        if (userError || !user) {
            return res.status(401).json({
                status: false,
                error: "Your login session is invalid or expired."
            });
        }
// Verify that the authenticated user belongs to this call.
const { callId } = req.body || {};

if (
    typeof callId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callId)
) {
    return res.status(400).json({
        status: false,
        error: "A valid call ID is required."
    });
}

const {
    data: call,
    error: callLookupError
} = await supabase
    .from("patriodx_calls")
    .select("id, caller_id, callee_id, status")
    .eq("id", callId)
    .maybeSingle();

if (callLookupError) {
    console.error(
        "Turnix call authorization lookup failed:",
        callLookupError
    );

    return res.status(500).json({
        status: false,
        error: "Could not verify call authorization."
    });
}

if (
    !call ||
    (
        call.caller_id !== user.id &&
        call.callee_id !== user.id
    )
) {
    return res.status(404).json({
        status: false,
        error: "Call not found or access denied."
    });
}

if (!["ringing", "accepted"].includes(call.status)) {
    return res.status(409).json({
        status: false,
        error: "This call is no longer active."
    });
}

// Use the verified call ID as the Turnix room label.
const turnixPayload = {
    ttl: 3600,
    room: call.id
};

        // Request temporary ICE credentials from Turnix.
        const turnixResponse = await fetch(
            "https://turnix.io/api/v1/credentials/ice",
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${turnixApiToken}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(turnixPayload)
            }
        );

        const turnixResult =
            await turnixResponse.json().catch(() => null);

        if (
            !turnixResponse.ok ||
            !Array.isArray(turnixResult?.iceServers) ||
            !turnixResult.iceServers.length
        ) {
            console.error(
                "Turnix credential request failed:",
                turnixResponse.status
            );

            return res.status(502).json({
                status: false,
                error: "Call relay credentials are temporarily unavailable."
            });
        }

        return res.status(200).json({
            status: true,
            iceServers: turnixResult.iceServers,
            expiresAt: turnixResult.expiresAt || null
        });

    } catch (error) {
        console.error(
            "PATRIODX TURN credentials error:",
            error
        );

        return res.status(500).json({
            status: false,
            error: "Could not prepare secure call connectivity."
        });
    }
}