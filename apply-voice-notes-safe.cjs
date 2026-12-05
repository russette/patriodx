const fs = require("fs");
const path = require("path");

const file = path.join(process.cwd(), "script.js");
let source = fs.readFileSync(file, "utf8");

function countOf(text, value) {
    return text.split(value).length - 1;
}

function replaceOnce(label, oldText, newText) {
    const newline = source.includes("\r\n") ? "\r\n" : "\n";

    const normalizedOldText = oldText
        .replace(/\r\n/g, "\n")
        .replace(/\n/g, newline);

    const normalizedNewText = newText
        .replace(/\r\n/g, "\n")
        .replace(/\n/g, newline);

    const count = countOf(source, normalizedOldText);

    if (count !== 1) {
        throw new Error(
            label + ": expected exactly one source match, found " + count
        );
    }

    source = source.replace(normalizedOldText, normalizedNewText);
    console.log("Validated:", label);
}

const voiceBlock = String.raw`
/* =========================================================
   PATRIODX VOICE NOTES
   Mutual-follow-only access; existing text/image sender
   remains unchanged.
========================================================= */

window.patriodxVoiceUrlCache =
    window.patriodxVoiceUrlCache || new Map();

window.patriodxVoiceSessionId =
    window.patriodxVoiceSessionId || 0;

window.patriodxVoiceRecorder = null;
window.patriodxVoiceStream = null;
window.patriodxVoiceChunks = [];
window.patriodxVoiceTimer = null;
window.patriodxVoiceBlob = null;
window.patriodxVoiceObjectUrl = null;
window.patriodxVoiceConversationId = null;
window.patriodxVoiceCancelled = false;

async function patriodxCanSendVoice(conversationId) {
    if (!currentUser || !conversationId) return false;

    try {
        const result = await supabaseClient.rpc(
            "patriodx_voice_conversation_allowed",
            {
                p_conversation_id: conversationId,
                p_user_id: currentUser.id
            }
        );

        if (result.error || result.data !== true) {
            showPATRIODXToast(
                "Voice notes are available only between mutual followers.",
                "info"
            );
            return false;
        }

        return true;
    } catch (error) {
        console.error("Voice permission check failed:", error);
        showPATRIODXToast(
            "Could not verify voice-note access.",
            "error"
        );
        return false;
    }
}

async function getPATRIODXVoiceUrl(storagePath) {
    if (!storagePath) return null;

    const cached = window.patriodxVoiceUrlCache.get(storagePath);
    if (cached) return cached;

    const { data, error } = await supabaseClient.storage
        .from("message-voice-notes")
        .createSignedUrl(storagePath, 1800);

    if (error) {
        console.error("Could not create voice-note link:", error);
        return null;
    }

    const url = data?.signedUrl || null;

    if (url) {
        window.patriodxVoiceUrlCache.set(storagePath, url);
    }

    return url;
}

async function attachPATRIODXVoicePlayer(row, message) {
    if (!row || !message?.attachment_url) return;

    const bubble = row.querySelector(".message-bubble");
    if (!bubble) return;

    if (bubble.querySelector(".patriodx-voice-placeholder, .patriodx-voice-audio")) {
        return;
    }

    const placeholder = document.createElement("div");
    placeholder.className = "patriodx-voice-placeholder patriodx-voice-loading";
    placeholder.textContent = "Loading voice note…";
    bubble.insertBefore(placeholder, bubble.firstChild);

    const url = await getPATRIODXVoiceUrl(message.attachment_url);

    if (!url || !row.isConnected || !placeholder.isConnected) {
        if (placeholder.isConnected) {
            placeholder.textContent = "Voice note unavailable.";
        }
        return;
    }

    const audio = document.createElement("audio");
    audio.className = "patriodx-voice-audio";
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = url;
    audio.setAttribute("aria-label", "Voice message");

    placeholder.replaceWith(audio);
}

function cancelPATRIODXVoiceRecording() {
    window.patriodxVoiceSessionId += 1;
    window.patriodxVoiceCancelled = true;

    if (window.patriodxVoiceTimer) {
        clearInterval(window.patriodxVoiceTimer);
        window.patriodxVoiceTimer = null;
    }

    const recorder = window.patriodxVoiceRecorder;

    if (recorder && recorder.state !== "inactive") {
        try {
            recorder.stop();
        } catch (error) {
            console.warn("Could not stop voice recorder:", error);
        }
    }

    if (window.patriodxVoiceStream) {
        window.patriodxVoiceStream.getTracks().forEach(track => track.stop());
    }

    if (window.patriodxVoiceObjectUrl) {
        URL.revokeObjectURL(window.patriodxVoiceObjectUrl);
    }

    window.patriodxVoiceRecorder = null;
    window.patriodxVoiceStream = null;
    window.patriodxVoiceChunks = [];
    window.patriodxVoiceBlob = null;
    window.patriodxVoiceObjectUrl = null;
    window.patriodxVoiceConversationId = null;

    const panel = document.getElementById("patriodxVoicePanel");
    if (panel) {
        panel.hidden = true;
        panel.innerHTML = "";
    }

    const button = document.getElementById("patriodxVoiceButton");
    if (button) {
        button.disabled = false;
        button.setAttribute("aria-label", "Record voice note");
        button.title = "Record voice note";
    }
}

window.cancelPATRIODXVoiceRecording = cancelPATRIODXVoiceRecording;

(function setupPATRIODXVoiceNotes() {
    if (!messageForm || !messageInput) return;
    if (document.getElementById("patriodxVoiceButton")) return;

    const voiceButton = document.createElement("button");
    voiceButton.type = "button";
    voiceButton.id = "patriodxVoiceButton";
    voiceButton.className = "patriodx-voice-button";
    voiceButton.textContent = "🎙";
    voiceButton.title = "Record voice note";
    voiceButton.setAttribute("aria-label", "Record voice note");

    const panel = document.createElement("div");
    panel.id = "patriodxVoicePanel";
    panel.className = "patriodx-voice-panel";
    panel.hidden = true;

    messageForm.insertBefore(voiceButton, messageInput);
    messageForm.insertAdjacentElement("afterend", panel);

    function showPanel(html) {
        panel.innerHTML = html;
        panel.hidden = false;
    }

    function getRecorderOptions() {
        if (typeof MediaRecorder === "undefined") return null;

        const types = [
            "audio/webm;codecs=opus",
            "audio/webm",
            "audio/mp4",
            "audio/aac",
            "audio/ogg;codecs=opus"
        ];

        for (const type of types) {
            if (MediaRecorder.isTypeSupported(type)) {
                return { mimeType: type };
            }
        }

        return {};
    }

    function updateRecordingTime(startedAt) {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        const display = panel.querySelector("[data-voice-time]");

        if (display) {
            const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
            const seconds = String(elapsed % 60).padStart(2, "0");
            display.textContent = minutes + ":" + seconds;
        }

        if (elapsed >= 120 && window.patriodxVoiceRecorder?.state === "recording") {
            window.patriodxVoiceRecorder.stop();
        }
    }

    voiceButton.addEventListener("click", async () => {
        if (window.patriodxVoiceRecorder?.state === "recording") {
            window.patriodxVoiceRecorder.stop();
            return;
        }

        if (window.patriodxVoiceBlob) {
            return;
        }

        const conversationId = activeConversationId;

        if (!conversationId || !currentUser) {
            showPATRIODXToast("Open a conversation first.", "info");
            return;
        }

        if (!navigator.mediaDevices?.getUserMedia ||
            typeof MediaRecorder === "undefined") {
            showPATRIODXToast(
                "Voice recording is not supported by this browser.",
                "warning"
            );
            return;
        }

        voiceButton.disabled = true;

        const allowed = await patriodxCanSendVoice(conversationId);

        if (!allowed || activeConversationId !== conversationId) {
            voiceButton.disabled = false;
            return;
        }

        const sessionId = ++window.patriodxVoiceSessionId;
        window.patriodxVoiceCancelled = false;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true
            });

            if (
                sessionId !== window.patriodxVoiceSessionId ||
                activeConversationId !== conversationId
            ) {
                stream.getTracks().forEach(track => track.stop());
                voiceButton.disabled = false;
                return;
            }

            const options = getRecorderOptions();
            if (!options) {
                stream.getTracks().forEach(track => track.stop());
                throw new Error("No supported audio recording format.");
            }

            const recorder = new MediaRecorder(stream, options);

            window.patriodxVoiceStream = stream;
            window.patriodxVoiceRecorder = recorder;
            window.patriodxVoiceChunks = [];
            window.patriodxVoiceConversationId = conversationId;

            showPanel(
                '<div class="patriodx-recording-status">' +
                    '<span>Recording</span> ' +
                    '<strong data-voice-time>00:00</strong>' +
                '</div>' +
                '<button type="button" data-voice-stop>Stop recording</button>' +
                '<button type="button" data-voice-cancel>Cancel</button>'
            );

            panel.querySelector("[data-voice-stop]").addEventListener(
                "click",
                () => recorder.state === "recording" && recorder.stop()
            );

            panel.querySelector("[data-voice-cancel]").addEventListener(
                "click",
                cancelPATRIODXVoiceRecording
            );

            recorder.addEventListener("dataavailable", event => {
                if (event.data?.size) {
                    window.patriodxVoiceChunks.push(event.data);
                }
            });

            recorder.addEventListener("stop", () => {
                if (window.patriodxVoiceCancelled) return;

                if (window.patriodxVoiceTimer) {
                    clearInterval(window.patriodxVoiceTimer);
                    window.patriodxVoiceTimer = null;
                }

                const mime = recorder.mimeType || "audio/webm";
                const blob = new Blob(window.patriodxVoiceChunks, {
                    type: mime
                });

                if (!blob.size || blob.size > 10 * 1024 * 1024) {
                    showPATRIODXToast(
                        "The recording is empty or exceeds 10 MB.",
                        "warning"
                    );
                    cancelPATRIODXVoiceRecording();
                    return;
                }

                window.patriodxVoiceBlob = blob;
                window.patriodxVoiceObjectUrl = URL.createObjectURL(blob);

                panel.innerHTML =
                    '<div class="patriodx-voice-preview">' +
                        '<audio controls preload="metadata" src="' +
                            window.patriodxVoiceObjectUrl +
                        '"></audio>' +
                    '</div>' +
                    '<button type="button" data-voice-send>Send voice note</button>' +
                    '<button type="button" data-voice-cancel>Discard</button>';

                voiceButton.disabled = false;

                panel.querySelector("[data-voice-cancel]").addEventListener(
                    "click",
                    cancelPATRIODXVoiceRecording
                );

                panel.querySelector("[data-voice-send]").addEventListener(
                    "click",
                    sendVoiceNote
                );
            });

            recorder.start();

            const startedAt = Date.now();
            window.patriodxVoiceTimer = setInterval(
                () => updateRecordingTime(startedAt),
                1000
            );

            voiceButton.disabled = false;
            voiceButton.textContent = "■";
            voiceButton.title = "Stop recording";
            voiceButton.setAttribute("aria-label", "Stop recording");
        } catch (error) {
            console.error("Voice recording failed:", error);
            cancelPATRIODXVoiceRecording();
            showPATRIODXToast(
                "Could not start recording. Check microphone permission.",
                "error"
            );
        }
    });

    async function sendVoiceNote() {
        const blob = window.patriodxVoiceBlob;
        const conversationId = window.patriodxVoiceConversationId;

        if (!blob || !conversationId || !currentUser) return;
        if (activeConversationId !== conversationId) {
            cancelPATRIODXVoiceRecording();
            return;
        }

        const sendButton = panel.querySelector("[data-voice-send]");
        if (sendButton) sendButton.disabled = true;

        const allowed = await patriodxCanSendVoice(conversationId);

        if (!allowed || activeConversationId !== conversationId) {
            if (sendButton) sendButton.disabled = false;
            return;
        }

        const rawMime = (blob.type || "audio/webm").split(";")[0].toLowerCase();
        const allowedMimes = [
            "audio/webm",
            "audio/mp4",
            "audio/aac",
            "audio/mpeg",
            "audio/ogg",
            "audio/wav",
            "audio/x-wav"
        ];

        if (!allowedMimes.includes(rawMime)) {
            showPATRIODXToast(
                "This browser produced an unsupported audio format.",
                "error"
            );
            if (sendButton) sendButton.disabled = false;
            return;
        }

        if (blob.size > 10 * 1024 * 1024) {
            showPATRIODXToast("Voice notes must be 10 MB or smaller.", "warning");
            if (sendButton) sendButton.disabled = false;
            return;
        }

        const extensions = {
            "audio/webm": "webm",
            "audio/mp4": "mp4",
            "audio/aac": "aac",
            "audio/mpeg": "mp3",
            "audio/ogg": "ogg",
            "audio/wav": "wav",
            "audio/x-wav": "wav"
        };

        const storagePath =
            currentUser.id + "/" +
            conversationId + "/" +
            crypto.randomUUID() + "." +
            extensions[rawMime];

        try {
            const { error: uploadError } = await supabaseClient.storage
                .from("message-voice-notes")
                .upload(storagePath, blob, {
                    upsert: false,
                    contentType: rawMime
                });

            if (uploadError) throw uploadError;

            const { error: insertError } = await supabaseClient
                .from("messages")
                .insert({
                    conversation_id: conversationId,
                    sender_id: currentUser.id,
                    content: "",
                    attachment_url: storagePath,
                    message_type: "voice"
                });

            if (insertError) {
                await supabaseClient.storage
                    .from("message-voice-notes")
                    .remove([storagePath]);
                throw insertError;
            }

            cancelPATRIODXVoiceRecording();

            if (activeConversationId === conversationId) {
                void loadMessages(conversationId);
            }

            showPATRIODXToast("Voice note sent.", "success");
        } catch (error) {
            console.error("Voice note send failed:", error);
            if (sendButton) sendButton.disabled = false;
            showPATRIODXToast("Could not send voice note.", "error");
        }
    }
})();

window.addEventListener("pagehide", () => {
    cancelPATRIODXVoiceRecording();
});
/* ---------- END PATRIODX VOICE NOTES ---------- */
`;

const voiceMarker =
    "/* ---------- PATRIODX MESSAGING ENHANCEMENT STYLES ---------- */";

replaceOnce(
    "Voice-note feature insertion point",
    voiceMarker,
    voiceBlock + "\n" + voiceMarker
);

replaceOnce(
    "Do not render voice attachments as images",
    "if (message.attachment_url) {\n            if (cachedAttachment) {",
    "if (message.attachment_url && message.message_type !== \"voice\") {\n            if (cachedAttachment) {"
);

replaceOnce(
    "Load voice-note placeholders into message history",
    'requestedList.innerHTML = renderedMessages.join("");\n    requestedList.scrollTop = requestedList.scrollHeight;',
    'requestedList.innerHTML = renderedMessages.join("");\n' +
    '    for (const voiceMessage of messages) {\n' +
    '        if (voiceMessage.message_type !== "voice" || !voiceMessage.attachment_url) continue;\n' +
    '        const voiceRow = requestedList.querySelector(\n' +
    '            `[data-message-id="${CSS.escape(String(voiceMessage.id))}"]`\n' +
    '        );\n' +
    '        if (voiceRow) void attachPATRIODXVoicePlayer(voiceRow, voiceMessage);\n' +
    '    }\n' +
    '    requestedList.scrollTop = requestedList.scrollHeight;'
);

replaceOnce(
    "Delete voice notes from their own bucket",
    '.select("id, sender_id, attachment_url, conversation_id")',
    '.select("id, sender_id, attachment_url, conversation_id, message_type")'
);

replaceOnce(
    "Use the correct storage bucket when deleting attachments",
    '        const { error: storageError } = await supabaseClient.storage\n' +
    '            .from("message-attachments")\n' +
    '            .remove([message.attachment_url]);',
    '        const storageBucket = message.message_type === "voice"\n' +
    '            ? "message-voice-notes"\n' +
    '            : "message-attachments";\n' +
    '        const { error: storageError } = await supabaseClient.storage\n' +
    '            .from(storageBucket)\n' +
    '            .remove([message.attachment_url]);'
);

replaceOnce(
    "Attach realtime voice players",
    '                messageList.querySelector(".messaging-empty-state")?.remove();\n' +
    '                messageList.appendChild(row);',
    '                messageList.querySelector(".messaging-empty-state")?.remove();\n' +
    '                messageList.appendChild(row);\n' +
    '                if (message.message_type === "voice" && message.attachment_url) {\n' +
    '                    void attachPATRIODXVoicePlayer(row, message);\n' +
    '                }'
);

replaceOnce(
    "Cancel recording when switching conversations",
    "activeConversationId = conversationId;",
    "cancelPATRIODXVoiceRecording();\nactiveConversationId = conversationId;"
);

const newline = source.includes("\r\n") ? "\r\n" : "\n";

const nullAssignmentPattern =
    /^([ \t]*)activeConversationId = null;$/gm;

const nullMatches = [...source.matchAll(nullAssignmentPattern)];

if (nullMatches.length !== 3) {
    throw new Error(
        "Conversation cleanup: expected 3 standalone resets, found " +
        nullMatches.length
    );
}

source = source.replace(
    nullAssignmentPattern,
    (_, indent) =>
        indent + "cancelPATRIODXVoiceRecording();" +
        newline + indent + "activeConversationId = null;"
);

console.log("Validated: all three conversation-exit cleanup locations");

if (
    source.includes("function setupPATRIODXVoiceNotes()") === false ||
    source.includes('from("message-voice-notes")') === false
) {
    throw new Error("Final voice-note validation failed.");
}

const backup = file + ".before-voice-notes-" +
    new Date().toISOString().replace(/[:.]/g, "-") + ".bak";

fs.copyFileSync(file, backup);
fs.writeFileSync(file, source, "utf8");

console.log("");
console.log("VOICE-NOTE PATCH APPLIED");
console.log("Backup:", backup);
