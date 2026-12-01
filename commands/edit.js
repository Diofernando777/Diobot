// commands/edit.js
const { downloadMediaMessage } = require('baileys');
const axios = require('axios');
const FormData = require('form-data');

const apisFaceSwap = [
    { name: "API 1", key: "f35b898796mshca2bc065b6050a1p1cd282jsn5d99c97b5a6b" },
    { name: "API 2", key: "918cf6be1emshd476e5b23809898p165ba8jsn2c6ff829a7a0" },
    { name: "API 3", key: "3970e6a878mshdf35e799b3be124p129c32jsn0dbd8a539737" },
    { name: "API 4", key: "688a2c57b2msh47bbf6504ba3c34p128784jsneb0b2787cd4a" },
    { name: "API 5", key: "b553ae262emshe6c02493ba1b5c2p1a5786jsnba9f6123bc0c" },
    { name: "API 6", key: "81b8430e7amshb3291a3d7e339a2p1b3436jsnebbdff042aea" },
    { name: "API 7", key: "385b02c520mshcbcb08b15b1e47dp14be5fjsn65ca328cc8ba" },
    { name: "API 8", key: "ebb9ad3797msh2abcff81c13d704p1e7e09jsndb92f682e085" },
    { name: "API 9", key: "22b504acb8msh1b21b9dc076f1b4p127180jsncbce2752cfd0" }
];

async function ejecutarEdit(sock, msg, msgText, from) {
    const textoLimpio = msgText ? msgText.trim().toLowerCase() : "";
    if (textoLimpio !== "edit") return;

    const contextInfo = msg.message?.extendedTextMessage?.contextInfo || msg.message?.imageMessage?.contextInfo;
    const quotedMessage = contextInfo?.quotedMessage;

    const isImage = !!msg.message?.imageMessage;
    const quotedImageMessage =
        quotedMessage?.imageMessage ||
        quotedMessage?.viewOnceMessage?.message?.imageMessage ||
        quotedMessage?.ephemeralMessage?.message?.imageMessage;

    if (!isImage || !quotedImageMessage) return;

    try {
        const donorBuffer = await downloadMediaMessage(msg, 'buffer');
        const targetBuffer = await downloadMediaMessage(
            { message: { imageMessage: quotedImageMessage } },
            'buffer'
        );

        if (!donorBuffer || !targetBuffer) return;

        const apiElegida = apisFaceSwap[Math.floor(Math.random() * apisFaceSwap.length)];

        const form = new FormData();
        form.append('source_image', donorBuffer, { filename: 'donor.jpg' });
        form.append('target_image', targetBuffer, { filename: 'target.jpg' });

        const response = await axios.post('https://deepfake-face-swap-ai.p.rapidapi.com/swap-face', form, {
            headers: {
                ...form.getHeaders(),
                'x-rapidapi-key': apiElegida.key,
                'x-rapidapi-host': 'deepfake-face-swap-ai.p.rapidapi.com'
            }
        });

        let finalImageBuffer;

        if (response.data.image_base64 || response.data.base64) {
            const b64 = (response.data.image_base64 || response.data.base64).replace(/^data:image\/\w+;base64,/, '');
            finalImageBuffer = Buffer.from(b64, 'base64');
        } else if (response.data.image_url) {
            const imgRes = await axios.get(response.data.image_url, {
                responseType: 'arraybuffer',
                timeout: 15000
            });
            finalImageBuffer = Buffer.from(imgRes.data);
        } else {
            throw new Error("Formato de respuesta desconocido de RapidAPI");
        }

        await sock.sendMessage(from, { image: finalImageBuffer }, { quoted: msg });

    } catch (error) {
        console.error("[EDIT] Error:", error.message || error);
        await sock.sendMessage(from, { text: "Fallo el face swap papu" }, { quoted: msg });
    }
}

module.exports = { ejecutarEdit, apisFaceSwap };