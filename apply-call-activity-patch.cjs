const fs = require("fs");

const file = "script.js";
const original = fs.readFileSync(file, "utf8");
const eol = original.includes("\r\n") ? "\r\n" : "\n";
let s = original.replace(/\r\n/g, "\n");

function replaceOnce(oldText, newText, label) {
    const first = s.indexOf(oldText);
    if (first < 0) throw new Error("Could not find expected source: " + label);
    if (s.indexOf(oldText, first + oldText.length) >= 0) {
        throw new Error("Source is not unique; refusing ambiguous patch: " + label);
    }
    s = s.slice(0, first) + newText + s.slice(first + oldText.length);
    console.log("PATCHED: " + label);
}

/* 1. Make call-history entries actionable. */
replaceOnce(
`        list.innerHTML = calls.map(call => {`,
`        if (list.dataset.patriodxCallActionsBound !== "true") {
            list.addEventListener("click", event => {
                const item = event.target.closest("[data-patriodx-redial]");
                if (!item || !list.contains(item)) return;

                const conversationId = item.dataset.conversationId;
                const peerId = item.dataset.peerId;
                const callType = item.dataset.callType;
                const peerName = item.dataset.peerName || "PATRIODX User";

                if (!conversationId || !peerId || !callType) return;

                if (typeof startPATRIODXCall === "function") {
                    void startPATRIODXCall(
                        conversationId,
                        peerId,
                        callType,
                        peerName
                    );
                }
            });

            list.dataset.patriodxCallActionsBound = "true";
        }

        list.innerHTML = calls.map(call => {`,
    "Call-history redial click handler"
);

replaceOnce(
`                <article class="calls-history-item">`,
`                <button
                    type="button"
                    class="calls-history-item patriodx-call-history-action"
                    data-patriodx-redial="true"
                    data-conversation-id="\${safe(call.conversation_id)}"
                    data-peer-id="\${safe(otherUserId)}"
                    data-call-type="\${safe(call.call_type)}"
                    data-peer-name="\${safe(name)}"
                    aria-label="\${safe("Call " + name + " using " + (call.call_type === "video" ? "video" : "voice"))}"
                    title="Call \${safe(name)} again">`,
    "Clickable call-history entry opening"
);

replaceOnce(
`                        <time>\${safe(date)}</time>
                    </div>

                </article>
            \`;

        }).join("");`,
`                        <time>\${safe(date)}</time>
                    </div>

                </button>
            \`;

        }).join("");`,
    "Clickable call-history entry closing"
);

/* 2. Load call activity alongside messages. */
replaceOnce(
`    if (!isCurrentRequest()) return;

    if (error) {
        console.error("Could not load messages:", error);`,
`    if (!isCurrentRequest()) return;

    if (error) {
        console.error("Could not load messages:", error);`,
    "Message query guard"
);

/* Insert the calls query after the existing message error handling. */
replaceOnce(
`        return;
    }

    if (!messages || messages.length === 0) {
        requestedList.innerHTML = \`
            <div class="messaging-empty-state">
                <h3>No messages yet</h3>
                <p>Send the first message.</p>
            </div>
        \`;
        return;
    }

    const latestOutgoing = [...messages]`,
`        return;
    }

    // Calls are stored in patriodx_calls, not as artificial message rows.
    // Both conversation participants can read their call activity through RLS.
    const { data: calls, error: callsError } = await supabaseClient
        .from("patriodx_calls")
        .select("id, conversation_id, caller_id, callee_id, call_type, status, created_at, answered_at, ended_at")
        .eq("conversation_id", requestedConversation)
        .order("created_at", { ascending: true });

    if (!isCurrentRequest()) return;

    if (callsError) {
        console.warn("Could not load conversation call activity:", callsError);
    }

    const conversationMessages = messages || [];
    const conversationCalls = callsError ? [] : (calls || []);

    if (conversationMessages.length === 0 && conversationCalls.length === 0) {
        requestedList.innerHTML = \`
            <div class="messaging-empty-state">
                <h3>No messages yet</h3>
                <p>Send the first message.</p>
            </div>
        \`;
        return;
    }

    const latestOutgoing = [...conversationMessages]`,
    "Load call activity and support call-only conversations"
);

/* 3. Safely merge call events and messages into one chronological timeline. */
replaceOnce(
`    if (!isCurrentRequest()) return;

    requestedList.innerHTML = renderedMessages.join("");
    for (const voiceMessage of messages) {`,
`    const renderedCallEvents = conversationCalls.map(call => {
        const outgoing = call.caller_id === currentUser.id;
        const peerId = outgoing ? call.callee_id : call.caller_id;
        const callType = call.call_type === "video" ? "video" : "voice";
        const icon = callType === "video" ? "video" : "phone";

        const statusLabels = {
            ringing: outgoing ? "Outgoing call" : "Incoming call",
            accepted: "Call connected",
            ended: "Call ended",
            missed: "Missed call",
            declined: "Call declined",
            cancelled: "Call cancelled",
            failed: "Call failed"
        };

        const statusLabel = statusLabels[call.status] || "Call activity";
        const startTime = call.answered_at
            ? new Date(call.answered_at).getTime()
            : null;
        const endTime = call.ended_at
            ? new Date(call.ended_at).getTime()
            : (call.status === "accepted" ? Date.now() : null);

        let durationLabel = "";
        if (startTime && endTime && endTime >= startTime) {
            const seconds = Math.floor((endTime - startTime) / 1000);
            const minutes = Math.floor(seconds / 60);
            const remainder = seconds % 60;
            durationLabel = minutes > 0
                ? \`\${minutes}m \${remainder}s\`
                : \`\${remainder}s\`;
        }

        const directionLabel = outgoing ? "Outgoing" : "Incoming";
        const timeLabel = formatMessageTime(call.created_at);

        return {
            createdAt: new Date(call.created_at).getTime() || 0,
            html: \`
                <div class="patriodx-call-event-row"
                     data-call-event-id="\${safe(call.id)}">
                    <div class="patriodx-call-event-card">
                        <span class="patriodx-call-event-icon">
                            <i data-lucide="\${icon}"></i>
                        </span>
                        <div class="patriodx-call-event-details">
                            <strong>\${safe(statusLabel)}</strong>
                            <span>\${safe(callType === "video" ? "Video call" : "Voice call")} · \${safe(directionLabel)}</span>
                            <time>\${safe(timeLabel)}\${durationLabel ? " · " + safe(durationLabel) : ""}</time>
                        </div>
                        <button type="button"
                                class="patriodx-call-event-redial"
                                data-patriodx-chat-redial="true"
                                data-conversation-id="\${safe(requestedConversation)}"
                                data-peer-id="\${safe(peerId)}"
                                data-call-type="\${safe(callType)}"
                                aria-label="Call back using \${safe(callType)}">
                            <i data-lucide="\${icon}"></i>
                        </button>
                    </div>
                </div>
            \`
        };
    });

    const timelineItems = [
        ...renderedMessages.map((html, index) => ({
            createdAt: new Date(conversationMessages[index].created_at).getTime() || 0,
            html
        })),
        ...renderedCallEvents
    ].sort((a, b) => a.createdAt - b.createdAt);

    if (!isCurrentRequest()) return;

    requestedList.innerHTML = timelineItems.map(item => item.html).join("");

    if (requestedList.dataset.patriodxChatCallActionsBound !== "true") {
        requestedList.addEventListener("click", event => {
            const button = event.target.closest("[data-patriodx-chat-redial]");
            if (!button || !requestedList.contains(button)) return;

            const conversationId = button.dataset.conversationId;
            const peerId = button.dataset.peerId;
            const callType = button.dataset.callType;

            if (!conversationId || !peerId || !callType) return;

            if (typeof startPATRIODXCall === "function") {
                void startPATRIODXCall(
                    conversationId,
                    peerId,
                    callType,
                    "PATRIODX User"
                );
            }
        });

        requestedList.dataset.patriodxChatCallActionsBound = "true";
    }

    for (const voiceMessage of conversationMessages) {`,
    "Chronological message and call timeline"
);

/* Ensure the rest of the message loader uses the normalized message array. */
replaceOnce(
`    for (const message of messages) {
        if (message.attachment_url &&`,
`    for (const message of conversationMessages) {
        if (message.attachment_url &&`,
    "Background attachment and reaction processing"
);

fs.writeFileSync(file, s.replace(/\n/g, eol), "utf8");
console.log("\\nPATRIODX call activity patch completed.");


