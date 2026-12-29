// The student's files. They stay in this browser (IndexedDB) and never leave the device.
// The name of a file includes its folders: "jogo/imagens/1.png". An empty folder is a name that ends in "/", without data.
// Here, a path is the name of a file, or of a folder with its "/".
const MAX_BYTES = 100 * 1024 * 1024, MAX_FILES = 3000;
const TEXT_SHOWN = 500 * 1024;
const IMAGE = /\.(png|jpe?g|gif|svg|webp)$/i;
const FIRST_FILE = "programa.py";

let database = null;
let current = null;     // name of the file in the editor

function openDatabase() {
    database ??= new Promise((resolve, reject) => {
        const request = indexedDB.open("pypam2", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("files", {keyPath: "name"});
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    return database;
}

async function withFiles(mode, action) {
    const transaction = (await openDatabase()).transaction("files", mode);
    const request = action(transaction.objectStore("files"));
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve(request?.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error || request?.error);
    });
}

const listFiles = () => withFiles("readonly", (files) => files.getAll());
const readFile = (name) => withFiles("readonly", (files) => files.get(name));

// All the changes, or none.
async function changeFiles(added, removed = []) {
    try {
        await withFiles("readwrite", (files) => {
            removed.forEach((name) => files.delete(name));
            added.forEach((file) => files.put(file));
        });
        return true;
    } catch (error) {
        alert("Não foi possível guardar as mudanças neste aparelho.");
        return false;
    }
}
const writeFiles = (items) => changeFiles(items.map(({name, data}) => ({name, data, modified: Date.now()})));
const writeFile = (name, data) => writeFiles([{name, data}]);

const encode = (text) => new TextEncoder().encode(text);
const isProgram = (name) => name.toLowerCase().endsWith(".py");

function asText(data) {
    try {
        return data.length <= TEXT_SHOWN ? new TextDecoder("utf-8", {fatal: true}).decode(data) : null;
    } catch (error) {
        return null;
    }
}

function validName(name) {
    return name && encode(name).length <= 250 && !/[\\\x00-\x1f\x7f]/.test(name) && name.split("/").every((part) => part.trim() && !part.startsWith("."));
}

const isFolder = (path) => path.endsWith("/");
const withoutSlash = (path) => path.replace(/\/$/, "");
const lastPart = (path) => withoutSlash(path).split("/").pop();
const parentOf = (path) => path.slice(0, withoutSlash(path).lastIndexOf("/") + 1);
const belongs = (name, path) => name === path || (isFolder(path) && name.startsWith(path));
const validPath = (path) => validName(withoutSlash(path));

// The first name that is of a file and also of a folder. With one of them, no program would run.
function clash(names) {
    const files = new Set(names.filter((name) => !isFolder(name)));
    for (const name of names) {
        for (let path = parentOf(name + (isFolder(name) ? "." : "")); path; path = parentOf(path)) {
            if (files.has(withoutSlash(path))) return withoutSlash(path);
        }
    }
    return null;
}

// Whether a new name can be used. If not, tells why.
function available(files, path) {
    const bare = withoutSlash(path);
    if (!validPath(path)) alert(`O nome "${bare}" não é aceito, ou é comprido demais.`);
    else if (files.some(({name}) => name === bare || name.startsWith(`${bare}/`))) alert(`"${bare}" já existe.`);
    else return true;
    return false;
}

// Folders stay when their last file leaves.
function emptied(paths, files) {
    const parents = [...new Set(paths.map(parentOf))].filter((parent) => parent && !files.some(({name}) => name.startsWith(parent)));
    return parents.map((name) => ({name, data: new Uint8Array(), modified: Date.now()}));
}

// Gives new names to files and folders, which is also how they move. moves: pairs of paths, all from the same folder.
async function relocate(moves) {
    await saveCurrent();
    const files = await listFiles(), added = [], removed = new Set();
    for (const [from, to] of moves) {
        if (isFolder(from) && to.startsWith(from)) return alert("Uma pasta não pode ir para dentro dela mesma.");
        if (!available(files, to)) return;
        for (const file of files.filter(({name}) => belongs(name, from))) {
            removed.add(file.name);
            added.push({...file, name: to + file.name.slice(from.length)});
        }
    }
    const refused = added.find(({name}) => !validPath(name));
    if (refused) return alert(`O nome "${refused.name}" é comprido demais.`);
    const kept = [...files.filter(({name}) => !removed.has(name)), ...added];
    if (!await changeFiles([...added, ...emptied(moves.map(([from]) => from), kept)], [...removed])) return;
    const mine = moves.find(([from]) => belongs(current, from));
    if (mine) showName(mine[1] + current.slice(mine[0].length));
    return true;
}

async function removePaths(paths) {
    await saveCurrent();
    const files = await listFiles(), out = ({name}) => paths.some((path) => belongs(name, path));
    if (!await changeFiles(emptied(paths, files.filter((file) => !out(file))), files.filter(out).map(({name}) => name))) return;
    if (out({name: current})) await openLastFile();
}

// The file in the editor

let saving = null;

function scheduleSave() {
    clearTimeout(saving);
    saving = setTimeout(saveCurrent, 400);
}

async function saveCurrent() {
    if (!saving) return;
    clearTimeout(saving);
    saving = null;
    await writeFile(current, encode(editor.state.doc.toString()));
}

addEventListener("pagehide", saveCurrent);
document.addEventListener("visibilitychange", () => { if (document.hidden) saveCurrent(); });

function edit(name, text) {
    showName(name);
    setEditorText(text);
}

function showName(name) {
    current = name;
    localStorage.setItem("pypam2_file", name);
    byId("file-name").textContent = name;
    byId("run").disabled = !isProgram(name);
    byId("run").textContent = isProgram(name) ? "▶ EXECUTAR" : "Abra um programa .py para executar";
}

async function openLastFile() {
    const files = await listFiles();
    const programs = files.filter((file) => isProgram(file.name)).sort((a, b) => b.modified - a.modified);
    const file = files.find((item) => item.name === localStorage.getItem("pypam2_file")) || programs[0];
    const text = file && asText(file.data);
    if (typeof text === "string") return edit(file.name, text);
    if (!files.some((item) => item.name === FIRST_FILE)) await writeFile(FIRST_FILE, new Uint8Array());
    edit(FIRST_FILE, asText((await readFile(FIRST_FILE)).data) ?? "");
}

async function openFile(name) {
    const file = await readFile(name);
    if (IMAGE.test(name)) return enlarge(URL.createObjectURL(new Blob([file.data], {type: imageType(name)})));
    const text = asText(file.data);
    if (text === null) return alert("Este arquivo não é um texto. Os seus programas podem abri-lo.");
    await saveCurrent();
    edit(name, text);
    closeSheet();
}

// A file saved by a program, which replaces the one with the same name
async function receiveFile(name, data) {
    if (typeof name !== "string" || !validName(name) || !(data instanceof Uint8Array)) return;
    const others = (await listFiles()).filter((file) => file.name !== name);
    if (others.length >= MAX_FILES || others.reduce((total, file) => total + file.data.length, data.length) > MAX_BYTES) {
        return alert(`"${name}" não foi guardado: o limite para todos os arquivos é de ${MAX_BYTES / 2 ** 20} MB.`);
    }
    if (clash([name, ...others.map((file) => file.name)])) return alert(`"${name}" não foi guardado: uma pasta e um arquivo não podem ter o mesmo nome.`);
    if (await writeFile(name, data) && name === current) edit(name, asText(data) ?? "");
}
