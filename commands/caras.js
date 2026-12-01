// commands/caras.js
const { downloadMediaMessage } = require('baileys');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const FormData = require('form-data');

const carasConfig = {
    1: { file: 'cara.png', key: 'f35b898796mshca2bc065b6050a1p1cd282jsn5d99c97b5a6b', error: "Saxoul es muy pesado xdxdxdxd." },
    2: { file: 'cara1.png', key: '918cf6be1emshd476e5b23809898p165ba8jsn2c6ff829a7a0', error: "Andrey whigga." },
    3: { file: 'cara2.png', key: '3970e6a878mshdf35e799b3be124p129c32jsn0dbd8a539737', error: "Se lo balearon xdxdxxxd." },
    4: { file: 'cara3.png', key: '688a2c57b2msh47bbf6504ba3c34p128784jsneb0b2787cd4a', error: "hastamañana deje dormir chao" },
    5: { file: 'cara4.png', key: 'b553ae262emshe6c02493ba1b5c2p1a5786jsnba9f6123bc0c', error: "Esto apenas comienza. Fue una batalla, pero ganaremos la guerra" },
    6: { file: 'cara6.png', key: '81b8430e7amshb3291a3d7e339a2p1b3436jsnebbdff042aea', error: "Tremendo fracasado cfffffffffffffffffffffffffffff" },
    7: { file: 'cara7.png', key: '385b02c520mshcbcb08b15b1e47dp14be5fjsn65ca328cc8ba', error: "Estoy en una situación: si hablo la embarro, si no hablo también la embarro... y cuando voy a cagar, no cago" },
    8: { file: 'cara8.png', key: 'ebb9ad3797msh2abcff81c13d704p1e7e09jsndb92f682e085', error: "Fallo" },
    9: { file: 'cara9.png', key: '22b504acb8msh1b21b9dc076f1b4p127180jsncbce2752cfd0', error: "*Babeaa*" }
};

async function handleCaraMaster(sock, msg, from, numeroCara) {
    const config = carasConfig[numeroCara];
    if (!config) return;

    const isQuotedImage = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.imageMessage;
    const isDirectImage = msg.message?.imageMessage;

    if (!isQuotedImage && !isDirectImage) return;

    try {
        const targetBuffer = await downloadMediaMessage(
            isDirectImage ? msg : { message: { imageMessage: isQuotedImage } },
            'buffer'
        );

        const sourcePath = path.join(__dirname, '..', 'assets', 'Caras', config.file);
        if (!fs.existsSync(sourcePath)) {
            throw new Error(`No existe ${config.file} en assets/Caras/`);
        }
        const sourceBuffer = fs.readFileSync(sourcePath);

        const form = new FormData();
        form.append('source_image', sourceBuffer, { filename: config.file });
        form.append('target_image', targetBuffer, { filename: 'target.jpg' });

        const response = await axios.post('https://deepfake-face-swap-ai.p.rapidapi.com/swap-face', form, {
            headers: {
                ...form.getHeaders(),
                'x-rapidapi-key': config.key,
                'x-rapidapi-host': 'deepfake-face-swap-ai.p.rapidapi.com'
            }
        });

        console.log("DEBUG RapidAPI respuesta:", response.data);

        let finalImageBuffer;

        // 1. Si devuelve base64 directo
        if (response.data.image_base64 || response.data.base64) {
            const b64 = (response.data.image_base64 || response.data.base64).replace(/^data:image\/\w+;base64,/, '');
            finalImageBuffer = Buffer.from(b64, 'base64');
        } 
        // 2. Si devuelve URL, intentamos descargarla manualmente con axios
        else if (response.data.image_url) {
            const imgRes = await axios.get(response.data.image_url, {
                responseType: 'arraybuffer',
                timeout: 15000
            });
            finalImageBuffer = Buffer.from(imgRes.data);
        } else {
            throw new Error("Formato de respuesta desconocido de RapidAPI");
        }

        await sock.sendMessage(from, { image: finalImageBuffer }, { quoted: msg });

    } catch (e) {
        console.error(`Error en cara ${numeroCara}:`, e.message || e);
        await sock.sendMessage(from, { text: config.error }, { quoted: msg });
    }
}

async function handleCaraCommand(sock, msg, from) { await handleCaraMaster(sock, msg, from, 1); }
async function handleCaraCommand2(sock, msg, from) { await handleCaraMaster(sock, msg, from, 2); }
async function handleCaraCommand3(sock, msg, from) { await handleCaraMaster(sock, msg, from, 3); }
async function handleCaraCommand4(sock, msg, from) { await handleCaraMaster(sock, msg, from, 4); }
async function handleCaraCommand5(sock, msg, from) { await handleCaraMaster(sock, msg, from, 5); }
async function handleCaraCommand6(sock, msg, from) { await handleCaraMaster(sock, msg, from, 6); }
async function handleCaraCommand7(sock, msg, from) { await handleCaraMaster(sock, msg, from, 7); }
async function handleCaraCommand8(sock, msg, from) { await handleCaraMaster(sock, msg, from, 8); }
async function handleCaraCommand9(sock, msg, from) { await handleCaraMaster(sock, msg, from, 9); }

module.exports = {
    handleCaraCommand,
    handleCaraCommand2,
    handleCaraCommand3,
    handleCaraCommand4,
    handleCaraCommand5,
    handleCaraCommand6,
    handleCaraCommand7,
    handleCaraCommand8,
    handleCaraCommand9
};