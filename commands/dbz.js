// commands/dbz.js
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

async function ejecutarDbz(sock, msg, content, from) {
    let browser;
    try {
        // Obtenemos el texto limpio eliminando el comando !dbz o dbz
        const texto = content.replace(/^dbz/i, "").trim();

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
        
        // Ruta corregida a assets/paginas/dbz/index.html desde commands/
        const dbzHtmlPath = path.join(__dirname, '..', 'assets', 'paginas', 'dbz', 'index.html');
        const fileUrl = pathToFileURL(dbzHtmlPath).href;
        const url = `${fileUrl}?texto=${encodeURIComponent(texto)}`;
        
        await page.goto(url, { waitUntil: 'networkidle0' });
        
        // Dimensiones específicas para DBZ: 853x480
        await page.setViewport({ width: 853, height: 480 });
        
        const screenshot = await page.screenshot({ 
            clip: { x: 0, y: 0, width: 853, height: 480 } 
        });
        
        await browser.close();

        const imageBuffer = Buffer.from(screenshot);
        await sock.sendMessage(from, { image: imageBuffer }, { quoted: msg });
    } catch (e) { 
        if (browser) await browser.close();
        console.error("Error en DBZ:", e);
        await sock.sendMessage(from, { text: "Padre Ball murio" }); 
    }
}

module.exports = { ejecutarDbz };