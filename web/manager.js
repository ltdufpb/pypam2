// The list of files, where the student creates, renames, moves, sends and downloads them.
let folder = "";        // the open one: "" or "jogo/"
let mode = "list";      // or "choosing", when the rows have boxes, or "moving", when the student looks for the destination
let moving = [];        // the paths that will move

async function openSheet() {
    await saveCurrent();
    folder = parentOf(current);
    await setMode("list");
    byId("sheet").hidden = false;
}

function closeSheet() { byId("sheet").hidden = true; }

byId("sheet").onclick = (event) => { if (event.target === byId("sheet")) closeSheet(); };

function openFolder(path) {
    folder = path;
    return showList();
}

function setMode(name) {
    mode = name;
    return showList();
}

function shownSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

function button(label, title, action, className = "") {
    const made = document.createElement("button");
    made.className = `header-btn ${className}`;
    made.title = title;
    made.setAttribute("aria-label", title);
    made.append(...[label].flat());
    made.onclick = action;
    return made;
}

function span(text) {
    const made = document.createElement("span");
    made.textContent = text;
    return made;
}

// A row with a box, to choose a file or a folder
function choice(path, label) {
    const row = document.createElement("label"), box = document.createElement("input");
    row.className = "header-btn open";
    box.type = "checkbox";
    box.value = path;
    box.onchange = showChosen;
    row.append(box, ...label);
    return row;
}

function folderRow(path, size) {
    const item = document.createElement("li"), name = lastPart(path), label = [span(`📁 ${name}`), span(shownSize(size))];
    const open = button(label, `Abrir a pasta ${name}/`, () => openFolder(path), "open");
    canMove(item, path);
    canReceive(item, () => path);
    open.disabled = mode === "moving" && moving.includes(path);
    if (mode === "choosing") item.append(choice(path, label));
    else if (mode === "moving") item.append(open);
    else item.append(open,
        button("✎", `Renomear a pasta ${name}/`, () => rename(path)),
        button("⤓", `Baixar a pasta ${name}/`, () => downloadZip(name, [path])),
        button("✕", `Excluir a pasta ${name}/`, () => remove([path])));
    return item;
}

function fileRow(name, size) {
    const item = document.createElement("li"), label = [span(lastPart(name)), span(shownSize(size))];
    item.classList.toggle("current", name === current);
    const open = button(label, `Abrir ${name}`, () => openFile(name), "open");
    canMove(item, name);
    open.disabled = mode === "moving";
    if (mode === "choosing") item.append(choice(name, label));
    else if (mode === "moving") item.append(open);
    else item.append(open,
        button("✎", `Renomear ${name}`, () => rename(name)),
        button("⤓", `Baixar ${name}`, () => download(name)),
        button("✕", `Excluir ${name}`, () => remove([name])));
    return item;
}

async function showList() {
    const files = await listFiles(), folders = new Map(), here = [];
    if (folder && !files.some(({name}) => name.startsWith(folder))) return openFolder(parentOf(folder));
    for (const {name, data} of files) {
        if (!name.startsWith(folder) || name === folder) continue;
        const end = name.indexOf("/", folder.length) + 1, path = name.slice(0, end);
        if (end) folders.set(path, (folders.get(path) || 0) + data.length);
        else here.push({name, size: data.length});
    }
    here.sort((a, b) => isProgram(b.name) - isProgram(a.name) || a.name.localeCompare(b.name));
    const rows = [...folders].sort(([a], [b]) => a.localeCompare(b)).map(([path, size]) => folderRow(path, size));
    rows.push(...here.map(({name, size}) => fileRow(name, size)));
    if (!rows.length) {
        rows.push(document.createElement("li"));
        rows[0].className = "empty";
        rows[0].textContent = "Pasta vazia.";
    }
    byId("file-list").replaceChildren(...rows);
    byId("previous").hidden = !folder;
    byId("folder-name").textContent = withoutSlash(folder) || "Meus arquivos";
    for (const part of document.querySelectorAll("#sheet [data-mode]")) part.hidden = !part.dataset.mode.split(" ").includes(mode);
    if (mode === "choosing") showChosen();
    byId("move-here").disabled = mode === "moving" && parentOf(moving[0]) === folder;
    const used = files.reduce((total, {data}) => total + data.length, 0);
    byId("sheet-note").textContent = mode === "choosing" ? "Para um jogo chegar dentro de uma pasta, marque a pasta inteira. Quem receber o ZIP toca em Enviar para abri-lo no PyPAM2."
        : mode === "moving" ? `Abra a pasta de destino e toque em Mover para cá. ${moving.length === 1 ? `Será movido: ${lastPart(moving[0])}` : `Serão movidos ${moving.length} itens`}.`
        : `${shownSize(used)} de ${MAX_BYTES / 2 ** 20} MB. Os arquivos ficam só neste aparelho e neste navegador. Baixe os importantes. Um ZIP enviado é aberto na pasta atual.${WITH_MOUSE ? " Arraste arquivos para uma pasta, ou do computador para cá." : ""}`;
}

function askName(message, suggestion) {
    const name = (prompt(message, suggestion) || "").trim();
    if (!name) return null;
    if (validName(name) && !name.includes("/")) return name;
    alert("Nome inválido. Não comece com ponto nem use barras.");
    return null;
}

async function newFile() {
    let name = askName("Nome do novo programa:", "");
    if (!name) return;
    if (!name.includes(".")) name += ".py";
    name = folder + name;
    if (!available(await listFiles(), name)) return;
    await saveCurrent();
    if (!await writeFile(name, new Uint8Array())) return;
    edit(name, "");
    closeSheet();
    editor.focus();
}

async function newFolder() {
    const name = askName("Nome da nova pasta:", ""), path = `${folder}${name}/`;
    if (!name || !available(await listFiles(), path) || !await writeFile(path, new Uint8Array())) return;
    return mode === "moving" ? openFolder(path) : showList();
}

async function rename(path) {
    const name = askName("Novo nome:", lastPart(path)), renamed = parentOf(path) + name + (isFolder(path) ? "/" : "");
    if (name && renamed !== path && await relocate([[path, renamed]])) return showList();
}

async function remove(paths) {
    const inside = (await listFiles()).filter(({name}) => !isFolder(name) && paths.some((path) => belongs(name, path))).length;
    const files = inside === 1 ? "1 arquivo" : `${inside} arquivos`, [first] = paths;
    const what = paths.length > 1 ? `os ${paths.length} itens marcados` : isFolder(first) ? `a pasta "${withoutSlash(first)}"` : `"${first}"`;
    if (!confirm(`Excluir ${what}${inside && (paths.length > 1 || isFolder(first)) ? `, com ${files}` : ""}?`)) return;
    await removePaths(paths);
    return setMode("list");
}

// Downloading

function save(name, data) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([data], {type: "application/octet-stream"}));
    link.download = lastPart(name);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
const download = async (name) => save(name, (await readFile(name)).data);

// The names in the ZIP are those of the list: they do not include the folder that is open.
async function downloadZip(name, paths) {
    const files = (await listFiles()).filter((file) => paths.some((path) => belongs(file.name, path)));
    save(`${name}.zip`, makeZip(files.map((file) => ({name: file.name.slice(folder.length), data: file.data}))));
}

// Choosing several

const boxes = () => [...byId("file-list").querySelectorAll("input")];
const chosenPaths = () => boxes().filter((box) => box.checked).map((box) => box.value);

function showChosen() {
    const {length} = chosenPaths();
    byId("chosen-count").textContent = length === 1 ? "1 marcado" : length ? `${length} marcados` : "Marque arquivos e pastas";
    for (const action of byId("choose-actions").children) action.disabled = !length;
}

function chooseAll() {
    const all = boxes(), on = all.some((box) => !box.checked);
    for (const box of all) box.checked = on;
    showChosen();
}

async function downloadChosen() {
    const paths = chosenPaths(), [first] = paths;
    const one = paths.length === 1 && (isFolder(first) ? lastPart(first) : lastPart(first).replace(/\.[^.]*$/, ""));
    const name = askName("Nome do arquivo ZIP:", one || lastPart(folder) || "projeto");
    if (!name) return;
    await downloadZip(name.replace(/\.zip$/i, ""), paths);
    return setMode("list");
}

const removeChosen = () => remove(chosenPaths());

// Moving. The destination is the folder that the student opens.
function moveChosen() {
    moving = chosenPaths();
    return setMode("moving");
}

const move = (paths, destination) => relocate(paths.map((path) => [path, destination + path.slice(parentOf(path).length)]));

async function moveHere() {
    if (await move(moving, folder)) return setMode("list");
}

function cancelMoving() {
    folder = parentOf(moving[0]);
    return setMode("list");
}

// Sending

// Receives files, with the folders in their paths, and ZIP files, which are opened as they are.
async function receiveUpload(chosen, destination = folder) {
    const hidden = (path) => path.split("/").some((part) => part.startsWith(".") || part === "__pycache__" || part === "__MACOSX");
    const wanted = chosen.filter(({path}) => !hidden(path)), received = [], full = `Não cabe: o limite para todos os arquivos é de ${MAX_BYTES / 2 ** 20} MB.`;
    if (wanted.reduce((total, {file}) => total + file.size, 0) > MAX_BYTES) return alert(full);     // before reading them
    for (const {path, file} of wanted) {
        const data = new Uint8Array(await file.arrayBuffer());
        if (!/\.zip$/i.test(path)) { received.push({name: path, data}); continue; }
        try {
            received.push(...(await openZip(data, MAX_BYTES)).map((item) => ({...item, name: parentOf(path) + item.name})));
        } catch (error) {
            alert(`Não foi possível abrir "${file.name}": ${error.message}`);
        }
    }
    const accepted = received.filter(({name}) => !hidden(name)).map(({name, data}) => ({name: destination + name, data}));
    const refused = accepted.find(({name}) => !validPath(name));
    if (refused) return alert(`O nome "${refused.name}" não é aceito. Renomeie o arquivo e envie de novo.`);
    if (!accepted.length) return;
    const files = await listFiles(), names = new Set(accepted.map(({name}) => name));
    const replaced = files.filter(({name}) => names.has(name) && !isFolder(name)).map(({name}) => name);
    const kept = files.filter((file) => !names.has(file.name)), all = [...kept, ...accepted], both = clash(all.map(({name}) => name));
    if (both) return alert(`"${both}" já existe, e uma pasta e um arquivo não podem ter o mesmo nome.`);
    if (all.reduce((total, {data}) => total + data.length, 0) > MAX_BYTES) return alert(full);
    if (all.length > MAX_FILES) return alert(`Não cabe: o limite é de ${MAX_FILES} arquivos.`);
    const shown = [...replaced.slice(0, 5), ...(replaced.length > 5 ? ["…"] : [])].join("\n");
    if (replaced.length && !confirm(replaced.length === 1 ? `Substituir "${shown}"?` : `Substituir ${replaced.length} arquivos com os mesmos nomes?\n\n${shown}`)) return;
    if (!await writeFiles(accepted)) return;
    navigator.storage?.persist?.();     // asks the browser not to erase the files
    const mine = accepted.find(({name}) => name === current);
    if (mine) edit(current, asText(mine.data) ?? "");
    // A project opens at its main program.
    const project = accepted.length > 1 && accepted.filter(({name}) => /(^|\/)(main|__main__)\.py$/.test(name)).sort((a, b) => a.name.length - b.name.length)[0];
    if (project) return openFile(project.name);
    return showList();
}

for (const id of ["upload", "upload-directory"]) {
    byId(id).onchange = async (event) => {
        const chosen = [...event.target.files].map((file) => ({path: file.webkitRelativePath || file.name, file}));
        event.target.value = "";
        await saveCurrent();
        await receiveUpload(chosen);
    };
}

// Dragging, on computers: rows move to a folder, and files of the computer are sent

const WITH_MOUSE = matchMedia("(pointer: fine)").matches;
let dragged = null;     // the path of the row

function canMove(item, path) {
    item.draggable = WITH_MOUSE && mode === "list";
    item.ondragstart = (event) => {
        dragged = path;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", path);
    };
    item.ondragend = () => { dragged = null; showTarget(null); };
}

function showTarget(element) {
    document.querySelector(".target")?.classList.remove("target");
    element?.classList.add("target");
}

// destination: a function that gives the folder, because the open one changes
function canReceive(element, destination) {
    const accepts = ({dataTransfer}) => mode === "list" && (dragged === null ? dataTransfer.types.includes("Files")
        : parentOf(dragged) !== destination() && !belongs(destination(), dragged));
    element.ondragover = (event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        showTarget(element);
    };
    element.ondrop = async (event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        showTarget(null);
        const path = dragged, where = destination();
        dragged = null;
        if (path !== null) return await move([path], where) && showList();
        const files = await dropped(event.dataTransfer).catch(() => alert("Não foi possível ler esses arquivos."));
        await saveCurrent();
        if (files) await receiveUpload(files, where);
    };
}
canReceive(byId("previous"), () => parentOf(folder));
canReceive(byId("sheet"), () => folder);
byId("sheet").ondragleave = (event) => { if (!event.relatedTarget) showTarget(null); };

// What nothing accepted. The browser would leave the page to show the file.
for (const name of ["dragover", "drop"]) {
    addEventListener(name, (event) => {
        showTarget(null);
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
    });
}

// Files and folders of the computer. All the entries are taken at once, because the browser empties the list after the event.
async function dropped(transfer) {
    const read = async (entry) => {
        if (entry.isFile) return [{path: entry.fullPath.slice(1), file: await new Promise((resolve, reject) => entry.file(resolve, reject))}];
        const reader = entry.createReader(), found = [];
        for (let some = null; !some || some.length;) {      // a folder comes in parts
            some = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
            found.push(...some);
        }
        return (await Promise.all(found.map(read))).flat();
    };
    return (await Promise.all([...transfer.items].filter(({kind}) => kind === "file").map((item) => {
        const entry = item.webkitGetAsEntry?.(), file = item.getAsFile();
        return entry ? read(entry) : [{path: file.name, file}];
    }))).flat();
}
