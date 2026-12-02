'use strict';

const STICKER_AUDIO_FIELD = 26;
const STICKER_AUDIO_TAG = (STICKER_AUDIO_FIELD << 3) | 2;
const PATCHED = Symbol.for('diobot.sound-sticker.encode-patched');
const AUDIO_TTL_MS = 60 * 60 * 1000;

const pendingAudio = new Map();

function keyOf(fileSha256) {
    return Buffer.from(fileSha256).toString('base64');
}

function attachAudio(fileSha256, audioMessageBytes) {
    const key = keyOf(fileSha256);
    pendingAudio.set(key, audioMessageBytes);
    setTimeout(() => pendingAudio.delete(key), AUDIO_TTL_MS).unref?.();
}

function installStickerAudioPatch(proto) {
    const StickerMessage = proto?.Message?.StickerMessage;
    if (!StickerMessage || StickerMessage.encode[PATCHED]) return;

    const originalEncode = StickerMessage.encode;
    const patchedEncode = function (message, writer) {
        const result = originalEncode.call(this, message, writer);
        try {
            if (message && message.fileSha256) {
                const audio = pendingAudio.get(keyOf(message.fileSha256));
                if (audio) result.uint32(STICKER_AUDIO_TAG).bytes(audio);
            }
        } catch (error) {
            console.error('[STICKER-AUDIO] Error inyectando campo 26:', error.message);
        }
        return result;
    };
    patchedEncode[PATCHED] = true;
    StickerMessage.encode = patchedEncode;
}

module.exports = { attachAudio, installStickerAudioPatch };
