// commands/peaky.js
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const puppeteer = require('puppeteer');

function getBrowserPath() {
    if (process.platform === 'win32') {
        const winPaths = [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
        ];
        return winPaths.find(p => fs.existsSync(p));
    }

    const cacheDir = path.join(__dirname, '..', '.cache', 'puppeteer', 'chrome');
    if (fs.existsSync(cacheDir)) {
        const versions = fs.readdirSync(cacheDir);
        for (const v of versions) {
            const chromeBin = path.join(cacheDir, v, 'chrome-linux64', 'chrome');
            if (fs.existsSync(chromeBin)) return chromeBin;
        }
    }

    return process.env.PUPPETEER_EXECUTABLE_PATH || undefined;
}

// ... dentro de ejecutarNota / ejecutarBana / etc., reemplaza el puppeteer.launch por:
const browser = await puppeteer.launch({
    executablePath: getBrowserPath(),
    headless: true,
    args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-zygote',
        '--single-process'
    ]
});
async function ejecutarPeaky(sock, msg, content, from) {
    let browser;
    try {
        browser = await puppeteer.launch({
            executablePath: getBrowserPath(),
            headless: true,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-gpu'
            ]
        });
        const page = await browser.newPage();
        
        // Ruta corregida a assets/paginas/peaky/index.html desde commands/
        const peakyHtmlPath = path.join(__dirname, '..', 'assets', 'paginas', 'peaky', 'index.html');
        const fileUrl = pathToFileURL(peakyHtmlPath).href;
        const url = `${fileUrl}?texto=${encodeURIComponent(content.slice(6))}`;
        
        await page.goto(url, { waitUntil: 'networkidle0' });
        
        // Establecemos el viewport exactamente a 720x429
        await page.setViewport({ width: 720, height: 429 });
        
        // Capturamos el área completa sin deformar (recorte 1:1)
        const screenshot = await page.screenshot({ 
            clip: { x: 0, y: 0, width: 720, height: 429 } 
        });
        
        await browser.close();

        const imageBuffer = Buffer.from(screenshot);
        await sock.sendMessage(from, { image: imageBuffer }, { quoted: msg });
    } catch (e) { 
        if (browser) await browser.close();
        console.error("Error en Peaky:", e);
        await sock.sendMessage(from, { text: "Es de caballeros cometer errores 🚬." }); 
    }
}

module.exports = { ejecutarPeaky };