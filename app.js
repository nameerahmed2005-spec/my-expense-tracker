

const firebaseConfig={
apiKey:"AIzaSyCCupf8EtI4Lk3bpNFgLs2B_-NsozHQS1g",
authDomain:"expense-tracker-2796a.firebaseapp.com",
databaseURL:"https://expense-tracker-2796a-default-rtdb.asia-southeast1.firebasedatabase.app",
projectId:"expense-tracker-2796a"
};

firebase.initializeApp(firebaseConfig);

const db = firebase.database();
const auth = firebase.auth();

// VERY IMPORTANT for mobile redirect login
firebase.auth().useDeviceLanguage();

auth.getRedirectResult()
.then((result) => {
    if (result.user) {
        console.log("Redirect login successful");
    }
})
.catch((error) => {
    console.error("Redirect login error:", error);
});

auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL)
.then(() => {
    console.log("Auth persistence ready");
})
.catch((err) => {
    console.error("Persistence error:", err);
});

let expensesRef = null;
const pendingHistoryWrites = new Set();
const pendingSaves = new Set();
let activeFormSave = null;
let savedMessageTimer;
let expensesListener = null;
let historyState = "loading";
let databaseConnected = null;
let authResolved = false;
let authChecked = false;
let loginTimeout = null;
    

const provider = new firebase.auth.GoogleAuthProvider();

const overlayLoginBtn = document.getElementById("overlayLoginBtn");
const loginOverlay = document.getElementById("loginOverlay");
const appContainer = document.getElementById("appContainer");
const logoutBtn = document.getElementById("logoutBtn");
const userAvatar = document.getElementById("userAvatar");
const userMenu = document.getElementById("userMenu");
const userName = document.getElementById("userName");
const loadingScreen = document.getElementById("loadingScreen");
const historyStatus = document.getElementById("historyStatus");
const historyContent = document.getElementById("historyContent");
const retryHistory = document.getElementById("retryHistory");
const historySearch = document.getElementById("historySearch");
const historyType = document.getElementById("historyType");
const historyCategory = document.getElementById("historyCategory");
const historySearchStatus = document.getElementById("historySearchStatus");
const monthExpansion = new Map();
let filteringHistory = false;
let signedInUserId = null;
const settingsKey = "__settings";
let accountSettings = {};
let browserSettings = { budgets: {}, walletOpenings: {} };
let importingSettings = false;
let displayedBudgetMonth = null;
let savedBudget = null;
let walletOpenings = new Map();
let renderedDate;
let assigningWallet = false;

historySearch.addEventListener("input", renderExpenses);

function updateHistoryStatus() {
    const ready = historyState === "ready";
    const failed = historyState === "error" || historyState === "denied";
    historyContent.hidden = !ready;
    retryHistory.hidden = !failed;

    let message = "";
    if (historyState === "denied") {
        message = "This account doesn’t have permission to read its transactions.";
    } else if (failed) {
        message = "Couldn’t load your transactions.";
    } else if (databaseConnected === false) {
        message = ready ? "Connection lost. Showing the last available history."
                        : "Waiting for a connection to load your transactions…";
    } else if (!ready) {
        message = "Loading transactions…";
    } else if (Object.keys(expenses).length === 0) {
        message = "No transactions yet.";
    }
    historyStatus.textContent = message;
}

function listenToHistory() {
    const ref = expensesRef;
    if (!ref || expensesListener) return;
    historyState = "loading";
    updateHistoryStatus();
    const onValue = snapshot => {
        if (expensesListener !== onValue) return;
        const { [settingsKey]: settings, ...transactions } = snapshot.val() || {};
        accountSettings = settings || {};
        expenses = transactions;
        historyState = "ready";
        refreshCategories();
        renderExpenses();
        updateHistoryStatus();
        importBrowserSettings();
    };
    expensesListener = onValue;
    ref.on("value", onValue, error => {
        if (expensesListener !== onValue) return;
        expensesListener = null; // Firebase cancelled this listener.
        expenses = {};
        historyState = error.code === "PERMISSION_DENIED" ? "denied" : "error";
        renderExpenses();
        updateHistoryStatus();
    });
}

retryHistory.onclick = listenToHistory;
db.ref(".info/connected").on("value", snapshot => {
    databaseConnected = snapshot.val() === true;
    if (expensesRef) {
        updateHistoryStatus();
        if (!databaseConnected && activeFormSave) releaseSavedForm();
        if (pendingSaves.size) updateSaveStatus();
        if (databaseConnected) importBrowserSettings();
    }
});

provider.setCustomParameters({
prompt: "select_account"
});
    
function startLogin() {

    // Show loading immediately
    loadingScreen.style.display = "flex";
    loginOverlay.style.display = "none";
    appContainer.style.display = "none";

    auth.signInWithPopup(provider)
    .catch(error => {

        console.log("Popup failed, switching to redirect...", error);

        auth.signInWithRedirect(provider);

    });
}

overlayLoginBtn.onclick = startLogin;

logoutBtn.onclick = () => {
    auth.signOut();
};

function showAccountAvatar(user) {
    const googleProfile = user.providerData?.find(profile => profile.providerId === "google.com");
    const name = user.displayName || googleProfile?.displayName || user.email || "User";
    userAvatar.textContent = name.trim().split(/\s+/).slice(0, 2)
        .map(word => Array.from(word)[0]).join("").toUpperCase() || "U";
    userAvatar.style.display = "block";

    const sources = [...new Set([user.photoURL, googleProfile?.photoURL].filter(Boolean))];
    if (!sources.length) return;

    const photo = new Image();
    photo.alt = "";
    photo.referrerPolicy = "no-referrer";
    photo.hidden = true;
    photo.onload = () => { photo.hidden = false; };
    photo.onerror = () => {
        if (sources.length) photo.src = sources.shift();
        else photo.remove();
    };
    userAvatar.appendChild(photo);
    photo.src = sources.shift();
}

auth.onAuthStateChanged((user) => {
    if (expensesRef && expensesListener) expensesRef.off("value", expensesListener);
    expensesRef = null;
    pendingHistoryWrites.clear();
    pendingSaves.clear();
    activeFormSave = null;
    closeTransactionEditor(false);
    cancelTransactionEdit.disabled = false;
    clearTimeout(editFeedbackTimer);
    historyEditFeedback.textContent = "";
    updateSaveStatus();
    failedSaves.replaceChildren();
    clearTimeout(holdTimer);
    touchDraggingID = null;
    longPressActive = false;
    ghost?.remove();
    ghost = null;
    expensesListener = null;
    expenses = {};
    signedInUserId = user?.uid ?? null;
    accountSettings = {};
    importingSettings = false;
    browserSettings = loadBrowserSettings();
    walletOpenings = new Map();
    walletForm.reset();
    walletStatus.textContent = "";
    assigningWallet = false;
    bulkWalletForm.reset();
    bulkWalletMonth.value = getLogicalDate().slice(0, 7);
    clearWalletAssignmentReview();
    assignWallet.disabled = removeWalletAssignments.disabled = false;
    bulkWalletStatus.textContent = "";
    editingID = null;
    loadCategories(user?.uid);
    displayedBudgetMonth = null;
    savedBudget = null;
    fillBudgetFields();
    budgetStatus.textContent = "";
    historySearch.value = "";
    historyType.value = "";
    historyCategory.value = "";
    monthExpansion.clear();
    filteringHistory = true;
    historyState = "loading";
    updateHistoryStatus();
    renderExpenses();
    transactionForm.reset();
    resetTransactionDate();
    transactionFields.disabled = false;
    typeSelect.onchange();
    transactionStatus.textContent = "";
    addBtn.textContent = "Add";

    // hide loading ONLY after Firebase decides
    if (loadingScreen.style.display !== "none") {
        loadingScreen.style.display = "none";
    }

    if (user) {

        loginOverlay.style.display = "none";
        appContainer.style.display = "block";

        logoutBtn.style.display = "block";
        showAccountAvatar(user);

        userName.textContent = user.displayName || "User";

        const uid = user.uid;

        expensesRef = db.ref("expenses/" + uid);
        listenToHistory();

    } else {

        appContainer.style.display = "none";
        loginOverlay.style.display = "flex";

        userAvatar.style.display = "none";
        userMenu.style.display = "none";

    }

});
    
let expenses={};
let editingID=null;
let ghost = null;
let touchDraggingID = null;

let holdTimer = null;
let longPressActive = false;

/* MOBILE DETECTION */
const isTouchDevice = 'ontouchstart' in window;

const addBtn=document.getElementById("addBtn");
const transactionForm = document.getElementById("transactionForm");
const transactionFormHome = document.getElementById("transactionFormHome");
const transactionEditor = document.getElementById("transactionEditor");
const cancelTransactionEdit = document.getElementById("cancelTransactionEdit");
const historyEditFeedback = document.getElementById("historyEditFeedback");
const editButtonsById = new Map();
let addFormDraft;
let editScrollY;
let editFeedbackTimer;
const transactionFields = document.getElementById("transactionFields");
const transactionStatus = document.getElementById("transactionStatus");
const saveStatus = document.getElementById("saveStatus");
const failedSaves = document.getElementById("failedSaves");
const amount = document.getElementById("amount");
const category = document.getElementById("category");
const categoryForm = document.getElementById("categoryForm");
const categoryToManage = document.getElementById("categoryToManage");
const categoryName = document.getElementById("categoryName");
const categoryIcon = document.getElementById("categoryIcon");
const categoryExamples = document.getElementById("categoryExamples");
const saveCategory = document.getElementById("saveCategory");
const archiveCategory = document.getElementById("archiveCategory");
const categoryStatus = document.getElementById("categoryStatus");
const defaultCategories = new Map([
    ["Food", { name: "Food", icon: "🍔", iconName: "Burger", examples: "Cafeteria, restaurants" }],
    ["Travel", { name: "Transport", icon: "🚌", iconName: "Bus", examples: "InDrive, bus" }],
    ["Hostel", { name: "Hostel", icon: "🏠", iconName: "House", examples: "Hostel-related purchases" }],
    ["Groceries", { name: "Groceries", icon: "🛒", iconName: "Shopping cart", examples: "Daily necessities" }],
    ["Mobile", { name: "Mobile", icon: "📱", iconName: "Phone", examples: "Internet packages" }],
    ["Entertainment", { name: "Entertainment", icon: "🎮", iconName: "Game controller", examples: "Games, subscriptions" }],
    ["Education", { name: "Education", icon: "📚", iconName: "Books", examples: "Books, printing" }],
    ["Shopping", { name: "Shopping", icon: "👕", iconName: "T-shirt", examples: "Clothes, accessories" }],
    ["Healthcare", { name: "Healthcare", icon: "💊", iconName: "Pill", examples: "Medicines" }],
    ["Misc", { name: "Miscellaneous", icon: "📦", iconName: "Package", examples: "Other expenses" }]
]);
const iconGroups = [
    ["Category defaults", Array.from(defaultCategories.values(), ({ icon, iconName }) => [icon, iconName])],
    ["Food and drink", [
        ["☕", "Coffee"], ["🍵", "Tea"], ["🍕", "Pizza"], ["🍜", "Noodles"],
        ["🍽️", "Meal"], ["🥤", "Cold drink"], ["🧁", "Dessert"], ["🛍️", "Shopping bags"]
    ]],
    ["Transport and travel", [
        ["🚗", "Car"], ["🛺", "Rickshaw"], ["🏍️", "Motorcycle"], ["⛽", "Fuel"],
        ["🚆", "Train"], ["✈️", "Flight"], ["🧳", "Luggage"], ["🅿️", "Parking"]
    ]],
    ["Home and bills", [
        ["🔑", "Keys"], ["🧺", "Laundry"], ["🧹", "Cleaning"], ["🛋️", "Furniture"],
        ["💡", "Electricity"], ["💧", "Water"], ["🔥", "Gas"], ["📶", "Internet"]
    ]],
    ["Study, work, and tech", [
        ["🎓", "Graduation"], ["✏️", "Stationery"], ["🖨️", "Printing"],
        ["💻", "Laptop"], ["🎧", "Headphones"], ["💼", "Work"]
    ]],
    ["Health and leisure", [
        ["🩺", "Checkup"], ["🦷", "Dental care"], ["💪", "Gym"], ["⚽", "Sports"],
        ["🎬", "Movies"], ["🎵", "Music"], ["🎟️", "Tickets"], ["🎁", "Gift"]
    ]],
    ["Money and other", [
        ["💵", "Cash"], ["💳", "Card"], ["🏦", "Bank"], ["🧾", "Receipt"],
        ["🔧", "Repairs"], ["🐾", "Pets"], ["❤️", "Donation"], ["⭐", "Favorite"]
    ]]
];
for (const [label, icons] of iconGroups) {
    const group = document.createElement("optgroup");
    group.label = label;
    for (const [icon, name] of icons) group.appendChild(new Option(icon + " " + name, icon));
    categoryIcon.appendChild(group);
}
let categoryStorageKey;
let categorySettings = new Map();
let categories = new Map();
const note = document.getElementById("note");
const transactionDate = document.getElementById("transactionDate");
const dateHint = document.getElementById("dateHint");
const themeBtn=document.getElementById("themeToggle");
const grandTotalEl=document.getElementById("grandTotal");
const personalTotalEl = document.getElementById("personalTotal");
const budgetForm = document.getElementById("budgetForm");
const budgetTitle = document.getElementById("budgetTitle");
const budgetMonth = document.getElementById("budgetMonth");
const budgetAmount = document.getElementById("budgetAmount");
const budgetCarryover = document.getElementById("budgetCarryover");
const budgetOtherPayments = document.getElementById("budgetOtherPayments");
const removeBudget = document.getElementById("removeBudget");
const budgetStatus = document.getElementById("budgetStatus");
const budgetSpent = document.getElementById("budgetSpent");
const budgetCashInflow = document.getElementById("budgetCashInflow");
const budgetCashOutflow = document.getElementById("budgetCashOutflow");
const budgetAvailable = document.getElementById("budgetAvailable");
const budgetFigures = document.getElementById("budgetFigures");
const budgetDailyLabel = document.getElementById("budgetDailyLabel");
const budgetDaily = document.getElementById("budgetDaily");
const budgetCurrency = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 });
const totalLoanedEl=document.getElementById("totalLoaned");
const totalDebtEl=document.getElementById("totalDebt");
const typeSelect=document.getElementById("type");
const personNameInput=document.getElementById("personName");
const transferFields = document.getElementById("transferFields");
const walletFrom = document.getElementById("walletFrom");
const walletTo = document.getElementById("walletTo");
const transactionWallet = document.getElementById("transactionWallet");
const walletOptions = document.getElementById("walletOptions");
const walletSummary = document.getElementById("walletSummary");
const walletBalances = document.getElementById("walletBalances");
const walletUnassigned = document.getElementById("walletUnassigned");
const walletForm = document.getElementById("walletForm");
const walletName = document.getElementById("walletName");
const walletOpening = document.getElementById("walletOpening");
const walletStatus = document.getElementById("walletStatus");
const bulkWalletForm = document.getElementById("bulkWalletForm");
const bulkWalletName = document.getElementById("bulkWalletName");
const bulkWalletMonth = document.getElementById("bulkWalletMonth");
const assignWallet = document.getElementById("assignWallet");
const reviewWalletAssignments = document.getElementById("reviewWalletAssignments");
const walletAssignmentReview = document.getElementById("walletAssignmentReview");
const walletAssignmentList = document.getElementById("walletAssignmentList");
const selectWalletAssignments = document.getElementById("selectWalletAssignments");
const removeWalletAssignments = document.getElementById("removeWalletAssignments");
const bulkWalletStatus = document.getElementById("bulkWalletStatus");
const loanChanges = new Map([
    ["Loaned", 1],
    ["Repayment received", -1]
]);
const debtChanges = new Map([
    ["Debt", 1],
    ["Repayment made", -1]
]);
const cashInTypes = new Set(["Income", "Repayment received"]);
const cashOutTypes = new Set(["Normal Expense", "Loaned", "Repayment made"]);
const transactionTypeLabels = new Map(Array.from(typeSelect.options, option => [option.value, option.text]));

for (const option of typeSelect.options) historyType.appendChild(option.cloneNode(true));
historyType.addEventListener("change", renderExpenses);
historyCategory.addEventListener("change", renderExpenses);

typeSelect.onchange = () => {
    const type = typeSelect.value;
    personNameInput.required = loanChanges.has(type) || debtChanges.has(type);
    personNameInput.hidden = !personNameInput.required;
    if (personNameInput.hidden) personNameInput.value = "";
    transferFields.hidden = type !== "Wallet transfer";
    category.hidden = !transferFields.hidden;
    transactionWallet.hidden = type === "Wallet transfer" || type === "Debt";
    if (transactionWallet.hidden) transactionWallet.value = "";
    if (transferFields.hidden) walletFrom.value = walletTo.value = "";
};

function loadCategories(uid) {
    categoryStorageKey = uid ? `expense-tracker:categories:${uid}` : null;
    categorySettings = new Map();
    categoryStatus.textContent = "";
    if (categoryStorageKey) {
        try {
            categorySettings = new Map(JSON.parse(localStorage.getItem(categoryStorageKey)) ?? []);
        } catch {
            categoryStatus.textContent = "Couldn’t load custom categories from this browser.";
        }
    }
    categoryToManage.value = "";
    category.selectedIndex = -1;
    refreshCategories();
    updateCategoryEditor();
}

function refreshCategories() {
    categories = new Map(defaultCategories);
    for (const expense of Object.values(expenses)) {
        if (expense.category && !categories.has(expense.category)) {
            categories.set(expense.category, { name: expense.category });
        }
    }
    for (const [id, details] of categorySettings) {
        categories.set(id, { ...categories.get(id), ...details });
    }

    const currentCategory = category.value;
    const hadCategorySelection = category.selectedIndex !== -1;
    const currentFilter = historyCategory.value;
    const currentEditor = categoryToManage.value;
    category.replaceChildren();
    historyCategory.replaceChildren(new Option("All categories", ""));
    categoryToManage.replaceChildren(new Option("New category", ""));
    for (const [id, details] of categories) {
        const { archived } = details;
        const label = categoryLabel(details) + (archived ? " (archived)" : "");
        if (!archived || expenses[editingID]?.category === id) category.add(new Option(label, id));
        historyCategory.add(new Option(label, id));
        categoryToManage.add(new Option(label, id));
    }
    category.add(new Option("Uncategorized", ""));
    if (hadCategorySelection && Array.from(category.options).some(option => option.value === currentCategory)) {
        category.value = currentCategory;
    }
    historyCategory.value = categories.has(currentFilter) ? currentFilter : "";
    categoryToManage.value = categories.has(currentEditor) ? currentEditor : "";
}

function categoryLabel({ name, icon }) {
    return icon ? icon + " " + name : name;
}

function updateCategoryEditor() {
    const selected = categories.get(categoryToManage.value);
    categoryName.value = selected?.name ?? "";
    categoryIcon.value = selected?.icon ?? "";
    categoryExamples.textContent = selected?.examples ?? "";
    categoryExamples.hidden = !selected?.examples;
    saveCategory.textContent = selected ? "Save changes" : "Add category";
    archiveCategory.hidden = !selected;
    archiveCategory.textContent = selected?.archived ? "Restore" : "Archive";
}

function storeCategory(id, details, message) {
    if (!categoryStorageKey) return;
    const updated = new Map(categorySettings).set(id, details);
    try {
        localStorage.setItem(categoryStorageKey, JSON.stringify(Array.from(updated)));
    } catch {
        categoryStatus.textContent = "Couldn’t save the category in this browser.";
        return;
    }
    categorySettings = updated;
    refreshCategories();
    categoryToManage.value = id;
    updateCategoryEditor();
    categoryStatus.textContent = message;
    renderExpenses();
}

categoryToManage.addEventListener("change", () => {
    categoryStatus.textContent = "";
    updateCategoryEditor();
});
categoryForm.addEventListener("submit", event => {
    event.preventDefault();
    const name = categoryName.value.trim().replace(/\s+/g, " ");
    if (!name) {
        categoryStatus.textContent = "Enter a category name.";
        return;
    }
    const selected = categoryToManage.value;
    const duplicate = Array.from(categories).some(([id, details]) =>
        id !== selected && [id, details.name].some(value => value.toLowerCase() === name.toLowerCase())
    );
    if (duplicate) {
        categoryStatus.textContent = "A category with that name already exists.";
        return;
    }
    const archived = categories.get(selected)?.archived ?? false;
    storeCategory(selected || name, { name, icon: categoryIcon.value, archived }, selected ? "Category updated." : "Category added.");
});
archiveCategory.addEventListener("click", () => {
    const id = categoryToManage.value;
    const selected = categories.get(id);
    if (!selected) return;
    const archived = !selected.archived;
    storeCategory(id, { name: selected.name, icon: selected.icon, archived }, archived ? "Category archived." : "Category restored.");
});

/* THEME */

function applyTheme(){
if(localStorage.getItem("theme")==="light"){
document.body.classList.add("light");
themeBtn.innerHTML="&#127769;";
}else{
document.body.classList.remove("light");
themeBtn.innerHTML="&#9728;&#65039;";
}
}

themeBtn.onclick=()=>{
localStorage.setItem(
"theme",
document.body.classList.contains("light") ? "dark":"light"
);
applyTheme();
};

if(!localStorage.getItem("theme")){
localStorage.setItem("theme","dark");
}
applyTheme();

function resetTransactionDate() {
    transactionDate.value = "";
    dateHint.textContent = "(leaving blank uses today)";
}

function getLogicalDate(){

    const now = new Date();

    const local = new Date(
        now.getTime() - now.getTimezoneOffset() * 60000
    );

    return local.toISOString().split("T")[0];
}

function formatDate(dateStr){

    if(dateStr==="No Date") return "No Date";

    const date = new Date(dateStr);

    const day = String(date.getUTCDate()).padStart(2,"0");

    const months = [
        "Jan","Feb","Mar","Apr","May","Jun",
        "Jul","Aug","Sep","Oct","Nov","Dec"
    ];

    const monthName = months[date.getUTCMonth()];

    const year = date.getUTCFullYear();

    return `${day}-${monthName}-${year}`;
}

function generateFullDateRange(grouped){

    const today = new Date();
    today.setHours(0,0,0,0);
    const start = new Date(today.getFullYear(), today.getMonth(), 1); // first day of month
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate()); // today

    let current = new Date(start);
    current.setHours(0,0,0,0);

    while(current <= end){

        const key = new Date(current.getTime() - current.getTimezoneOffset() * 60000).toISOString().split("T")[0];

        if(!grouped[key]) grouped[key] = [];

        current.setDate(current.getDate()+1);
    }

    return grouped;
}

function addPersonAmount(totals, personName, amount) {
    const name = String(personName || "").trim().replace(/\s+/g, " ") || "Unknown";
    const key = name.toLowerCase();
    const entry = totals.get(key);
    if (entry) {
        entry.amount += amount;
    } else {
        totals.set(key, { name, amount });
    }
}

function renderPersonTotals(container, totals) {
    const rows = Array.from(totals.values())
        .filter(entry => entry.amount > 0)
        .sort((a, b) => b.amount - a.amount)
        .map(({ name, amount }) => {
            const row = document.createElement("div");
            row.textContent = `• ${name}: Rs ${amount}`;
            return row;
        });
    container.replaceChildren(...rows);
}

async function changeHistoryEntry(id, targetDay) {
    const ref = expensesRef;
    if (!ref || !Object.hasOwn(expenses, id) || pendingHistoryWrites.has(id) || pendingSaves.has(id)) return;
    if (id === editingID && transactionFields.disabled) return;

    const deleting = targetDay === undefined;
    if (deleting && !confirm("Delete this expense?")) return;
    if (!deleting && (expenses[id].date || "No Date") === targetDay) return;

    pendingHistoryWrites.add(id);
    try {
        const entryRef = ref.child(id);
        if (deleting) {
            await entryRef.remove();
            if (expensesRef === ref && editingID === id) {
                if (closeTransactionEditor()) return;
                editingID = null;
                refreshCategories();
                transactionForm.reset();
                resetTransactionDate();
                typeSelect.onchange();
                addBtn.textContent = "Add";
                transactionStatus.textContent = "";
            }
        } else {
            const result = await entryRef.transaction(current => {
                if (current == null) return;
                return { ...current, date: targetDay };
            });
            if (expensesRef !== ref) return;
            if (!result.committed) {
                alert("This transaction is no longer available to move.");
                return;
            }
            const target = Array.from(document.querySelectorAll("[data-day]"))
                .find(element => element.dataset.day === targetDay);
            target?.classList.add("drop-success");
            setTimeout(() => target?.classList.remove("drop-success"), 400);
        }
    } catch {
        if (expensesRef === ref) {
            alert(deleting ? "Couldn’t delete the transaction. Try again." : "Couldn’t move the transaction. Try again.");
        }
    } finally {
        if (expensesRef === ref) pendingHistoryWrites.delete(id);
    }
}

function getTransactionType(entry) {
    return transactionTypeLabels.has(entry.type) ? entry.type : "Normal Expense";
}

function normalizeWallet(name) {
    return (name ?? "").trim().replace(/\s+/g, " ");
}

function isUnassignedWallet(entry) {
    return entry && entry.type !== "Wallet transfer" && entry.type !== "Debt" && !normalizeWallet(entry.wallet);
}

function walletSettingKey(name) {
    return Array.from(new TextEncoder().encode(normalizeWallet(name).toLowerCase()), byte =>
        byte.toString(16).padStart(2, "0")).join("");
}

function normalizeBudget(value) {
    const amount = typeof value === "number" ? value : value?.amount;
    const settings = {
        amount: Number.isFinite(amount) && amount > 0 ? amount : null,
        carryover: Number.isFinite(value?.carryover) ? value.carryover : 0,
        otherPayments: Number.isFinite(value?.otherPayments) ? value.otherPayments : 0
    };
    return settings.amount || settings.carryover || settings.otherPayments ? settings : null;
}

function loadBrowserSettings() {
    const budgets = {};
    const walletOpenings = {};
    const settings = { budgets, walletOpenings };
    if (!signedInUserId) return settings;
    const budgetPrefix = `expense-tracker:budget:${signedInUserId}:`;
    try {
        const openings = JSON.parse(localStorage.getItem(`expense-tracker:wallets:${signedInUserId}`)) ?? [];
        for (const [, opening] of openings) {
            const name = normalizeWallet(opening.name);
            if (name && Number.isFinite(opening.amount)) walletOpenings[walletSettingKey(name)] = { name, amount: opening.amount };
        }
        for (let index = 0; index < localStorage.length; index++) {
            const key = localStorage.key(index);
            if (!key?.startsWith(budgetPrefix)) continue;
            const month = key.slice(budgetPrefix.length);
            if (!/^\d{4}-\d{2}$/.test(month)) continue;
            const budget = normalizeBudget(JSON.parse(localStorage.getItem(key)));
            if (budget) budgets[month] = budget;
        }
    } catch {
        console.warn("Couldn’t import all settings from this browser.");
    }
    return settings;
}

async function importBrowserSettings() {
    const ref = expensesRef;
    if (!ref || historyState !== "ready" || databaseConnected !== true || importingSettings) return;
    const groups = Object.entries(browserSettings);
    if (!groups.some(([group, values]) => Object.keys(values).some(key => !Object.hasOwn(accountSettings[group] || {}, key)))) return;

    importingSettings = true;
    try {
        await ref.child(settingsKey).transaction(current => {
            const next = { ...current };
            let changed = false;
            for (const [group, values] of groups) {
                const missing = Object.entries(values).filter(([key]) => !Object.hasOwn(next[group] || {}, key));
                if (!missing.length) continue;
                next[group] = { ...next[group], ...Object.fromEntries(missing) };
                changed = true;
            }
            if (changed) return next;
        }, undefined, false);
    } catch {
        if (expensesRef === ref) {
            budgetStatus.textContent = walletStatus.textContent = "Couldn’t sync settings saved in this browser.";
        }
    }
}

async function saveAccountSetting(path, value, status, success) {
    const ref = expensesRef;
    if (!ref) return;
    if (historyState !== "ready" || databaseConnected !== true) {
        status.textContent = "Reconnect to save this setting to your account.";
        return;
    }
    status.textContent = "Saving to your account…";
    try {
        await ref.child(settingsKey).child(path).set(value);
        if (expensesRef === ref) status.textContent = success;
    } catch {
        if (expensesRef === ref) status.textContent = "Couldn’t sync this change. Try saving again.";
    }
}

function calculateWalletBalances(records, today) {
    const balances = new Map();
    let unassigned = 0;
    for (const [key, { name, amount }] of walletOpenings) balances.set(key, { name, amount });

    function applyMovement(name, amount) {
        const key = name.toLowerCase();
        const wallet = balances.get(key);
        if (wallet) wallet.amount += amount;
        else balances.set(key, { name, amount });
    }

    for (const entry of records) {
        const type = getTransactionType(entry);
        if (type === "Debt") continue;
        const amount = Number(entry.amount || 0);
        const future = entry.date && entry.date !== "No Date" && entry.date > today;
        const recordedAmount = future ? 0 : amount;
        if (type === "Wallet transfer") {
            const from = normalizeWallet(entry.walletFrom);
            const to = normalizeWallet(entry.walletTo);
            if (from && to) {
                applyMovement(from, -recordedAmount);
                applyMovement(to, recordedAmount);
            }
        } else {
            const name = normalizeWallet(entry.wallet);
            if (name) applyMovement(name, cashInTypes.has(type) ? recordedAmount : -recordedAmount);
            else unassigned++;
        }
    }
    return { balances, unassigned };
}

function renderWallets(today) {
    const selectedWallet = normalizeWallet(walletName.value).toLowerCase();
    const previousOpening = walletOpenings.get(selectedWallet)?.amount;
    walletOpenings = new Map(Object.values({ ...browserSettings.walletOpenings, ...accountSettings.walletOpenings })
        .map(opening => [normalizeWallet(opening.name).toLowerCase(), opening]));
    if (walletOpening.value === String(previousOpening ?? "")) {
        walletOpening.value = walletOpenings.get(selectedWallet)?.amount ?? "";
    }
    const { balances, unassigned } = calculateWalletBalances(Object.values(expenses), today);
    const wallets = Array.from(balances.values()).sort((a, b) => a.name.localeCompare(b.name));
    walletOptions.replaceChildren(...wallets.map(({ name }) => new Option(name, name)));
    walletBalances.replaceChildren(...wallets.map(({ name, amount }) => {
        const row = document.createElement("div");
        const label = document.createElement("dt");
        const value = document.createElement("dd");
        label.textContent = name;
        value.textContent = "Rs " + budgetCurrency.format(amount);
        row.append(label, value);
        return row;
    }));
    const total = wallets.reduce((sum, wallet) => sum + wallet.amount, 0);
    walletSummary.textContent = wallets.length ? "Wallet balances · Rs " + budgetCurrency.format(total) : "Wallet balances";
    walletUnassigned.textContent = unassigned
        ? `${unassigned} ${unassigned === 1 ? "transaction has" : "transactions have"} no wallet assigned.`
        : "";
    bulkWalletForm.hidden = Object.keys(expenses).length === 0 && !assigningWallet;
}

function getWalletBulkSelection() {
    const name = normalizeWallet(bulkWalletName.value);
    const month = bulkWalletMonth.value;
    if (!name) {
        bulkWalletStatus.textContent = "Enter a wallet name.";
        bulkWalletName.focus();
        return;
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        bulkWalletStatus.textContent = "Choose a month.";
        bulkWalletMonth.focus();
        return;
    }
    return { name, month };
}

function belongsToMonth(entry, month) {
    return typeof entry?.date === "string" && entry.date.startsWith(month + "-");
}

async function changeWalletAssignments(ids, update, progress, describeResult) {
    const ref = expensesRef;
    if (!ref || assigningWallet || historyState !== "ready") return;
    if (databaseConnected !== true) {
        bulkWalletStatus.textContent = "Reconnect to change wallet assignments.";
        return;
    }
    assigningWallet = assignWallet.disabled = removeWalletAssignments.disabled = true;
    bulkWalletStatus.textContent = progress;
    let changed = 0;
    let failed = 0;
    for (let index = 0; index < ids.length && expensesRef === ref; index += 12) {
        await Promise.all(ids.slice(index, index + 12).map(async id => {
            if (pendingHistoryWrites.has(id) || pendingSaves.has(id)) {
                failed++;
                return;
            }
            pendingHistoryWrites.add(id);
            try {
                const result = await ref.child(id).transaction(update, undefined, false);
                if (result.committed) changed++;
            } catch {
                failed++;
            } finally {
                if (expensesRef === ref) pendingHistoryWrites.delete(id);
            }
        }));
    }

    if (expensesRef !== ref) return;
    assigningWallet = assignWallet.disabled = removeWalletAssignments.disabled = false;
    renderWallets(getLogicalDate());
    const result = describeResult(changed);
    bulkWalletStatus.textContent = failed ? result + ` ${failed} couldn’t be updated. Try again for the remaining entries.` : result;
    return changed;
}

bulkWalletForm.addEventListener("submit", event => {
    event.preventDefault();
    if (assigningWallet) return;
    const selection = getWalletBulkSelection();
    if (!selection) return;
    const { name, month } = selection;
    const matches = entry => isUnassignedWallet(entry) && belongsToMonth(entry, month);
    const ids = Object.keys(expenses).filter(id => matches(expenses[id]));
    if (!ids.length) {
        bulkWalletStatus.textContent = `No unassigned transactions in ${month}.`;
        return;
    }
    if (!confirm(`Assign ${ids.length} unassigned transaction(s) in ${month} to ${name}?`)) return;
    return changeWalletAssignments(ids, entry => {
        if (matches(entry)) return { ...entry, wallet: name };
    }, `Assigning transactions to ${name}…`, changed => `Assigned ${changed} transaction(s) in ${month} to ${name}.`);
});

function clearWalletAssignmentReview() {
    reviewedWalletSelection = undefined;
    walletAssignmentList.replaceChildren();
    walletAssignmentReview.hidden = true;
}

let reviewedWalletSelection;
bulkWalletName.addEventListener("input", clearWalletAssignmentReview);
bulkWalletMonth.addEventListener("change", clearWalletAssignmentReview);
reviewWalletAssignments.addEventListener("click", () => {
    if (assigningWallet) return;
    const selection = getWalletBulkSelection();
    if (!selection) return;
    clearWalletAssignmentReview();
    const { name, month } = selection;
    reviewedWalletSelection = selection;
    for (const [id, entry] of Object.entries(expenses)) {
        if (!walletAssignmentOutsideMonth(entry, selection)) continue;
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = id;
        const label = document.createElement("label");
        const date = entry.date || "No Date";
        label.append(checkbox, `${date} · Rs ${entry.amount}${entry.note ? " · " + entry.note : ""}`);
        walletAssignmentList.appendChild(label);
    }
    const count = walletAssignmentList.children.length;
    walletAssignmentReview.hidden = count === 0;
    bulkWalletStatus.textContent = count
        ? `Review ${count} ${name} assignment(s) outside ${month}.`
        : `No ${name} assignments outside ${month}.`;
});

function walletAssignmentOutsideMonth(entry, { name, month }) {
    return entry && entry.type !== "Wallet transfer" && entry.type !== "Debt" && !belongsToMonth(entry, month)
        && normalizeWallet(entry.wallet).toLowerCase() === name.toLowerCase();
}

selectWalletAssignments.addEventListener("click", () => {
    for (const input of walletAssignmentList.querySelectorAll("input")) input.checked = true;
});
removeWalletAssignments.addEventListener("click", async () => {
    if (assigningWallet || walletAssignmentReview.hidden) return;
    const selection = reviewedWalletSelection;
    const ids = Array.from(walletAssignmentList.querySelectorAll("input:checked"), input => input.value);
    if (!ids.length) {
        bulkWalletStatus.textContent = "Select the assignments to remove.";
        return;
    }
    if (!confirm(`Remove ${ids.length} ${selection.name} assignment(s) outside ${selection.month}?`)) return;
    const changed = await changeWalletAssignments(ids, entry => {
        if (!walletAssignmentOutsideMonth(entry, selection)) return;
        const updated = { ...entry };
        delete updated.wallet;
        return updated;
    }, "Removing selected wallet assignments…", count => `Removed ${count} wallet assignment(s). Transactions were kept.`);
    if (changed !== undefined) clearWalletAssignmentReview();
});

walletName.addEventListener("change", () => {
    const opening = walletOpenings.get(normalizeWallet(walletName.value).toLowerCase());
    walletOpening.value = opening?.amount ?? "";
});
walletForm.addEventListener("submit", event => {
    event.preventDefault();
    if (!signedInUserId) return;
    const name = normalizeWallet(walletName.value);
    const amount = walletOpening.valueAsNumber;
    if (!name || !Number.isFinite(amount)) {
        walletStatus.textContent = "Enter a wallet name and opening balance.";
        return;
    }
    return saveAccountSetting(`walletOpenings/${walletSettingKey(name)}`, { name, amount }, walletStatus, "Opening balance synced to your account.");
});

function emptyCashTotals() {
    return { expenses: 0, inflow: 0, outflow: 0 };
}

function addCashTotals(totals, { expenses, inflow, outflow }) {
    totals.expenses += expenses;
    totals.inflow += inflow;
    totals.outflow += outflow;
}

function formatSpending({ expenses, inflow, outflow }) {
    const spending = `Personal expenses Rs ${expenses} · Cash outflow Rs ${outflow}`;
    return inflow ? `${spending} · Cash inflow Rs ${inflow}` : spending;
}

function fillBudgetFields() {
    budgetAmount.value = savedBudget?.amount ?? "";
    budgetCarryover.value = savedBudget?.carryover || "";
    budgetOtherPayments.value = savedBudget?.otherPayments || "";
}

function renderBudget(today, totals) {
    if (!signedInUserId) return;

    const month = today.slice(0, 7);
    const monthChanged = displayedBudgetMonth !== month;
    if (monthChanged) {
        displayedBudgetMonth = month;
        budgetStatus.textContent = "";
    }
    const nextBudget = normalizeBudget(accountSettings.budgets?.[month] ?? browserSettings.budgets[month]);
    if (monthChanged || JSON.stringify(savedBudget) !== JSON.stringify(nextBudget)) {
        savedBudget = nextBudget;
        fillBudgetFields();
    }

    const date = new Date(today);
    const monthName = date.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    const daysLeft = lastDay - date.getUTCDate() + 1;
    budgetTitle.textContent = "Monthly budget";
    budgetMonth.textContent = monthName;
    budgetSpent.textContent = "Rs " + budgetCurrency.format(totals.expenses);
    budgetCashInflow.textContent = "Rs " + budgetCurrency.format(totals.inflow);
    budgetCashOutflow.textContent = "Rs " + budgetCurrency.format(totals.outflow);
    const startingCash = (savedBudget?.carryover ?? 0) - (savedBudget?.otherPayments ?? 0);
    removeBudget.hidden = savedBudget === null;
    budgetFigures.hidden = !savedBudget?.amount;
    if (budgetFigures.hidden) return;

    const available = savedBudget.amount + startingCash;
    const remaining = Math.round((available - totals.outflow) * 100) / 100;
    budgetAvailable.textContent = "Rs " + budgetCurrency.format(available);
    const remainingAmount = "Rs " + budgetCurrency.format(Math.abs(remaining));
    budgetTitle.textContent += remaining < 0
        ? ` · ${remainingAmount} over budget`
        : ` · ${remainingAmount} remaining`;
    budgetDailyLabel.textContent = `Per day through month-end (${daysLeft} ${daysLeft === 1 ? "day" : "days"})`;
    budgetDaily.textContent = "Rs " + budgetCurrency.format(Math.max(0, remaining) / daysLeft);
}

function storeBudget(value) {
    if (!displayedBudgetMonth) return;
    if (displayedBudgetMonth !== getLogicalDate().slice(0, 7)) {
        renderExpenses();
        budgetStatus.textContent = "A new month has started. Review this month’s budget.";
        return;
    }
    return saveAccountSetting(`budgets/${displayedBudgetMonth}`, value ?? { removed: true }, budgetStatus,
        value ? "Budget synced to your account." : "Monthly settings removed.");
}

budgetForm.addEventListener("submit", event => {
    event.preventDefault();
    if (budgetForm.checkValidity()) {
        const settings = {
            amount: budgetAmount.valueAsNumber || null,
            carryover: budgetCarryover.valueAsNumber || 0,
            otherPayments: budgetOtherPayments.valueAsNumber || 0
        };
        return storeBudget(settings.amount || settings.carryover || settings.otherPayments ? settings : null);
    }
});
removeBudget.addEventListener("click", () => storeBudget(null));
window.addEventListener("focus", () => {
    if (historyState === "ready" && renderedDate !== getLogicalDate()) {
        renderExpenses();
    }
});

function renderExpenses(){
const expenseList = document.getElementById("expenseList");
editButtonsById.clear();
const today = getLogicalDate();
renderedDate = today;
const currentMonth = today.slice(0, 7);
if (!filteringHistory) {
    for (const group of expenseList.querySelectorAll("details[data-month]")) {
        monthExpansion.set(group.dataset.month, group.open);
    }
}
const search = historySearch.value.trim().toLowerCase();
const searchTerms = search ? search.split(/\s+/) : [];
const selectedType = historyType.value;
const selectedCategory = historyCategory.value;
filteringHistory = Boolean(search || selectedType || selectedCategory);
expenseList.replaceChildren();

const loanedByPerson = new Map();
const debtByPerson = new Map();
let grouped={};

Object.entries(expenses).forEach(([id,exp])=>{

const date=exp.date||"No Date";

if(!grouped[date]) grouped[date]=[];

grouped[date].push({id,...exp});

const amount = Number(exp.amount||0);
const type = getTransactionType(exp);
if (loanChanges.has(type)) addPersonAmount(loanedByPerson, exp.personName, amount * loanChanges.get(type));
if (debtChanges.has(type)) addPersonAmount(debtByPerson, exp.personName, amount * debtChanges.get(type));

});

if (Object.keys(grouped).length > 0) grouped = generateFullDateRange(grouped);

const outstanding = balances => Array.from(balances.values()).reduce((total, entry) => total + Math.max(0, entry.amount), 0);
totalLoanedEl.textContent = "Rs " + budgetCurrency.format(outstanding(loanedByPerson));
totalDebtEl.textContent = "Rs " + budgetCurrency.format(outstanding(debtByPerson));

// Update breakdown displays
const loanedBreakdownEl = document.getElementById("loanedBreakdown");
const debtBreakdownEl = document.getElementById("debtBreakdown");

renderPersonTotals(loanedBreakdownEl, loanedByPerson);
renderPersonTotals(debtBreakdownEl, debtByPerson);


const dailyTotals = new Map();
const monthlyTotals = new Map();
const lifetimeTotals = emptyCashTotals();
const monthToDate = emptyCashTotals();
for (const [day, entries] of Object.entries(grouped)) {
    const totals = emptyCashTotals();
    for (const entry of entries) {
        const amount = Number(entry.amount || 0);
        const type = getTransactionType(entry);
        if (type === "Normal Expense") totals.expenses += amount;
        if (cashInTypes.has(type)) totals.inflow += amount;
        if (cashOutTypes.has(type)) totals.outflow += amount;
    }
    dailyTotals.set(day, totals);
    addCashTotals(lifetimeTotals, totals);
    if (day === "No Date") continue;

    const month = day.slice(0, 7);
    if (month === currentMonth && day <= today) addCashTotals(monthToDate, totals);
    const monthTotals = monthlyTotals.get(month) || emptyCashTotals();
    addCashTotals(monthTotals, totals);
    monthlyTotals.set(month, monthTotals);
}
personalTotalEl.textContent = "Total personal expenses: Rs " + lifetimeTotals.expenses;
grandTotalEl.textContent = "Total cash outflow: Rs " + lifetimeTotals.outflow;
renderBudget(today, monthToDate);
renderWallets(today);


/* ===== SORT DAYS NEWEST FIRST ===== */

const sortedDays = Object.entries(grouped)
    .sort((a,b)=>{

        if(a[0] === "No Date") return 1;
        if(b[0] === "No Date") return -1;

        return new Date(b[0]) - new Date(a[0]);

    });


/* ===== RENDER DAYS ===== */

const monthGroups = new Map();
let matchingCount = 0;
sortedDays.forEach(([day, entries]) => {
    const dateText = search ? day + " " + formatDate(day) : "";
    const visibleEntries = filteringHistory ? entries.filter(expense => {
        const type = getTransactionType(expense);
        if (selectedType && selectedType !== type) return false;
        if (selectedCategory && selectedCategory !== expense.category) return false;
        if (!search) return true;

        const text = [
            expense.note,
            expense.personName,
            expense.category,
            categories.get(expense.category)?.name,
            expense.walletFrom,
            expense.walletTo,
            type === "Debt" ? "" : expense.wallet,
            type,
            transactionTypeLabels.get(type),
            dateText
        ].join(" ").toLowerCase();
        return searchTerms.every(term => text.includes(term));
    }) : entries;
    if (filteringHistory && visibleEntries.length === 0) return;
    matchingCount += visibleEntries.length;

    let parent = expenseList;
    if (day !== "No Date") {
        const month = day.slice(0, 7);
        if (!monthGroups.has(month)) {
            const group = document.createElement("details");
            group.dataset.month = month;
            group.open = filteringHistory || (monthExpansion.get(month) ?? (month === currentMonth));

            const monthName = new Date(month + "-01").toLocaleDateString("en-US", {
                month: "long", year: "numeric", timeZone: "UTC"
            });
            const summary = document.createElement("summary");
            summary.textContent = monthName + " — " + formatSpending(monthlyTotals.get(month));
            group.appendChild(summary);
            expenseList.appendChild(group);
            monthGroups.set(month, group);
        }
        parent = monthGroups.get(month);
    }

    /* ===== FULL DAY CONTAINER ===== */

    const dayContainer = document.createElement("div");

    dayContainer.dataset.day = day;


    /* ===== DRAG & DROP ===== */

    dayContainer.addEventListener("dragenter",(e)=>{
        e.preventDefault();
        dayContainer.classList.add("drop-target");
    });


    dayContainer.addEventListener("dragover",(e)=>{
        e.preventDefault();
    });


    dayContainer.addEventListener("dragleave",(e)=>{

        if(!dayContainer.contains(e.relatedTarget)){
            dayContainer.classList.remove("drop-target");
        }

    });


    dayContainer.addEventListener("drop",(e)=>{

        e.preventDefault();

        const draggedID = e.dataTransfer.getData("text/plain");

        dayContainer.classList.remove("drop-target");
        return changeHistoryEntry(draggedID, day);

    });


    /* ===== HEADER ===== */

    const header = document.createElement("div");

    header.className = "day-header";

    header.textContent =
        `${formatDate(day)} — ${formatSpending(dailyTotals.get(day))}`;

    dayContainer.appendChild(header);


    /* ===== ENTRIES ===== */

    const dayList = document.createElement("ul");
    dayContainer.appendChild(dayList);

    visibleEntries.forEach(exp => {

        const li = document.createElement("li");

        li.draggable = true;


        /* ===== MOBILE TOUCH DRAG ===== */

        li.addEventListener("touchstart",(e)=>{

            if(!isTouchDevice) return;

            longPressActive = false;

            const touch = e.touches[0];

            holdTimer = setTimeout(()=>{

                longPressActive = true;

                if(navigator.vibrate){
                    navigator.vibrate(10);
                }

                touchDraggingID = exp.id;

                li.classList.add("dragging");


                if(ghost){
                    ghost.remove();
                    ghost = null;
                }


                ghost = li.cloneNode(true);

                ghost.classList.add("drag-ghost");

                ghost.style.left =
                    (touch.clientX + 10) + "px";

                ghost.style.top =
                    (touch.clientY + 10) + "px";

                document.body.appendChild(ghost);

            },600);

        });


        li.addEventListener("dragstart",(e)=>{

            if(ghost){
                ghost.remove();
                ghost = null;
            }

            li.classList.add("dragging");

            e.dataTransfer.setData(
                "text/plain",
                exp.id
            );


            ghost = li.cloneNode(true);

            ghost.classList.add("drag-ghost");

            document.body.appendChild(ghost);


            if(!isTouchDevice){

                e.dataTransfer.setDragImage(
                    new Image(),
                    0,
                    0
                );

            }

        });


        li.addEventListener("dragend",()=>{

            li.classList.remove("dragging");

            if(ghost){
                ghost.remove();
                ghost = null;
            }

        });


        /* ===== EXPENSE TEXT ===== */

        const text = document.createElement("span");

        const type = getTransactionType(exp);

        const typeLabel =
            type !== "Normal Expense"
            ? `[${transactionTypeLabels.get(type)}] `
            : '';

        const wallet = type === "Wallet transfer" && exp.walletFrom && exp.walletTo
            ? `${exp.walletFrom} → ${exp.walletTo}`
            : type === "Debt" ? "" : exp.wallet;
        const walletLabel = wallet ? ` · ${wallet}` : "";
        const personLabel = exp.personName ? `${exp.personName} - ` : "";

        const categoryDetails = categories.get(exp.category);
        const displayCategory = categoryDetails ? categoryLabel(categoryDetails) : exp.category;
        const categoryText = displayCategory ? ` - ${displayCategory}` : "";
        const noteLabel = exp.note ? ` (${exp.note})` : "";
        text.textContent = `${typeLabel}${personLabel}Rs ${exp.amount}${categoryText}${noteLabel}${walletLabel}`;


        /* ===== EDIT BUTTON ===== */

        const editBtn =
            document.createElement("button");

        editBtn.textContent = "Edit";

        editBtn.className = "small-btn";
        editButtonsById.set(exp.id, editBtn);


        /* ===== DELETE BUTTON ===== */

        const deleteBtn =
            document.createElement("button");

        deleteBtn.textContent = "Delete";

        deleteBtn.className = "small-btn";


        /* Prevent drag when clicking buttons */

        editBtn.addEventListener(
            "mousedown",
            e => e.stopPropagation()
        );

        deleteBtn.addEventListener(
            "mousedown",
            e => e.stopPropagation()
        );


        /* ===== EDIT ===== */

        editBtn.onclick = ()=>{
            if (transactionFields.disabled) return;
            openTransactionEditor();
            transactionStatus.textContent = "";

            amount.value = exp.amount;

            typeSelect.value = type;

            personNameInput.value =
                exp.personName || "";
            walletFrom.value = exp.walletFrom || "";
            walletTo.value = exp.walletTo || "";
            transactionWallet.value = exp.wallet || "";
            transactionWallet.dataset.original = normalizeWallet(exp.wallet);

            editingID = exp.id;
            refreshCategories();
            category.value = exp.category || "";

            note.value =
                exp.note || "";

            transactionDate.value = exp.date && exp.date !== "No Date" ? exp.date : "";
            transactionDate.dataset.original = transactionDate.value;
            dateHint.textContent = "(blank keeps the recorded date)";

            addBtn.textContent = "Update";
            typeSelect.onchange();
            amount.focus({ preventScroll: true });

        };


        /* ===== DELETE ===== */

        deleteBtn.onclick = () => changeHistoryEntry(exp.id);


        /* ===== BUTTON CONTAINER ===== */

        const btns =
            document.createElement("div");

        btns.appendChild(editBtn);

        btns.appendChild(deleteBtn);


        li.appendChild(text);

        li.appendChild(btns);

        dayList.appendChild(li);

    });


    /* ===== ADD DAY TO LIST ===== */

    parent.appendChild(dayContainer);

});

historySearchStatus.textContent = filteringHistory && matchingCount === 0
    ? "No matching transactions."
    : "";

}

/* ADD / UPDATE */

function openTransactionEditor() {
    addFormDraft = [amount, typeSelect, personNameInput, transactionWallet, walletFrom, walletTo, category, note, transactionDate]
        .map(field => [field, field.value]);
    editScrollY = window.scrollY;
    transactionFormHome.style.minHeight = transactionFormHome.getBoundingClientRect().height + "px";
    transactionEditor.appendChild(transactionForm);
    transactionEditor.showModal();
}

function closeTransactionEditor(restoreFocus = true) {
    if (!transactionEditor.open) return false;
    const id = editingID;
    editingID = null;
    transactionFormHome.appendChild(transactionForm);
    transactionFormHome.style.minHeight = "";
    transactionEditor.close();
    refreshCategories();
    resetTransactionDate();
    for (const [field, value] of addFormDraft) field.value = value;
    addFormDraft = undefined;
    addBtn.textContent = "Add";
    transactionStatus.textContent = "";
    typeSelect.onchange();
    if (restoreFocus) {
        editButtonsById.get(id)?.focus({ preventScroll: true });
        window.scrollTo({ top: editScrollY, behavior: "instant" });
    }
    return true;
}

cancelTransactionEdit.onclick = () => {
    if (!transactionFields.disabled) closeTransactionEditor();
};
transactionEditor.addEventListener("cancel", event => {
    event.preventDefault();
    cancelTransactionEdit.onclick();
});

function showEditFeedback(message) {
    clearTimeout(editFeedbackTimer);
    historyEditFeedback.textContent = message;
    editFeedbackTimer = setTimeout(() => { historyEditFeedback.textContent = ""; }, 3000);
}

function releaseSavedForm() {
    activeFormSave = null;
    const closedEditor = closeTransactionEditor();
    transactionFields.disabled = cancelTransactionEdit.disabled = false;
    if (closedEditor) {
        if (databaseConnected !== true) showEditFeedback("Update queued. It will sync when connected.");
        return;
    }
    editingID = null;
    refreshCategories();
    addBtn.textContent = "Add";
    amount.value = "";
    note.value = "";
    walletFrom.value = walletTo.value = "";
    resetTransactionDate();
}

function updateSaveStatus(saved = false) {
    clearTimeout(savedMessageTimer);
    const count = pendingSaves.size;
    if (count) {
        const entries = count === 1 ? "1 transaction" : count + " transactions";
        saveStatus.textContent = databaseConnected === true
            ? `Saving ${entries}…`
            : `${entries} waiting to sync. Keep this tab open until connected.`;
    } else {
        saveStatus.textContent = saved ? "Transaction saved." : "";
        if (saved) savedMessageTimer = setTimeout(() => { saveStatus.textContent = ""; }, 3000);
    }
}

function showFailedSave(entry, data, isEdit) {
    const row = document.createElement("div");
    row.textContent = `Couldn’t save ${data.type} of Rs ${data.amount}${data.note ? " (" + data.note + ")" : ""}. `;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry";
    retry.onclick = () => {
        if (pendingSaves.has(entry.key) || pendingHistoryWrites.has(entry.key)) {
            transactionStatus.textContent = "Wait for the current change to finish, then retry.";
            return;
        }
        row.remove();
        return saveEntry(entry, data, isEdit);
    };
    row.appendChild(retry);
    failedSaves.appendChild(row);
}

async function saveEntry(entry, data, isEdit) {
    const ref = expensesRef;
    pendingSaves.add(entry.key);
    updateSaveStatus();
    let saved = false;
    try {
        await (isEdit ? entry.update(data) : entry.set(data));
        if (expensesRef !== ref) return;
        saved = true;
        if (activeFormSave === entry) releaseSavedForm();
        if (isEdit) showEditFeedback("Transaction updated.");
    } catch {
        if (expensesRef !== ref) return;
        if (activeFormSave === entry) {
            activeFormSave = null;
            transactionFields.disabled = cancelTransactionEdit.disabled = false;
            transactionStatus.textContent = "Couldn’t save the transaction. Try again.";
        } else {
            showFailedSave(entry, data, isEdit);
            if (isEdit) showEditFeedback("Couldn’t sync the update. Retry from the Add form.");
        }
    } finally {
        if (expensesRef === ref) {
            pendingSaves.delete(entry.key);
            updateSaveStatus(saved);
        }
    }
}

transactionForm.onsubmit = async (event) => {
    event.preventDefault();
    if (transactionFields.disabled) return;
    if (pendingHistoryWrites.has(editingID) || pendingSaves.has(editingID)) {
        transactionStatus.textContent = "Wait for the current change to finish, then save.";
        return;
    }
    const ref = expensesRef;
    if (!ref) {
        transactionStatus.textContent = "Sign in to save a transaction.";
        return;
    }

    const value = amount.valueAsNumber;
    if (!Number.isFinite(value) || value <= 0) {
        transactionStatus.textContent = "Enter an amount greater than zero.";
        amount.focus();
        return;
    }

    const type = typeSelect.value;
    const needsPerson = loanChanges.has(type) || debtChanges.has(type);
    const personName = needsPerson ? personNameInput.value.trim().replace(/\s+/g, " ") : "";
    if (needsPerson && !personName) {
        transactionStatus.textContent = "Enter the person's name for this transaction.";
        personNameInput.focus();
        return;
    }

    const isTransfer = type === "Wallet transfer";
    const from = isTransfer ? normalizeWallet(walletFrom.value) : "";
    const to = isTransfer ? normalizeWallet(walletTo.value) : "";
    if (isTransfer && (!from || !to || from.toLowerCase() === to.toLowerCase())) {
        transactionStatus.textContent = "Enter two different wallets for this transfer.";
        (from ? walletTo : walletFrom).focus();
        return;
    }

    const usesWallet = !isTransfer && type !== "Debt";
    const data = {
        amount: value, type, personName, category: isTransfer ? "" : category.value, note: note.value,
        walletFrom: from || null, walletTo: to || null,
        wallet: usesWallet ? normalizeWallet(transactionWallet.value) || null : null
    };
    const isEdit = editingID !== null;
    if (isEdit && usesWallet && normalizeWallet(transactionWallet.value) === transactionWallet.dataset.original) {
        delete data.wallet;
    }
    if (!transactionDate.validity.valid) {
        transactionStatus.textContent = "Enter a valid transaction date.";
        transactionDate.focus();
        return;
    }
    if (!isEdit) {
        data.date = transactionDate.value || getLogicalDate();
    } else if (transactionDate.value && transactionDate.value !== transactionDate.dataset.original) {
        data.date = transactionDate.value;
    }
    const entry = isEdit ? ref.child(editingID) : ref.push();
    transactionStatus.textContent = "";
    if (databaseConnected === true) {
        activeFormSave = entry;
        transactionFields.disabled = cancelTransactionEdit.disabled = true;
    } else {
        releaseSavedForm();
    }
    return saveEntry(entry, data, isEdit);
};

/* AUTO SCROLL WHILE DRAGGING */

document.addEventListener("touchmove",(e)=>{

    // cancel long press if user moves before hold completes
    if (!longPressActive && holdTimer) {
        clearTimeout(holdTimer);
    }

    if(!touchDraggingID || !ghost) return;

    e.preventDefault();

    const touch = e.touches[0];

    /* AUTO SCROLL */

    const margin = 80;

    if(touch.clientY < margin){
        window.scrollBy(0,-8);
    }
    else if(window.innerHeight - touch.clientY < margin){
        window.scrollBy(0,8);
    }

    ghost.style.left = (touch.clientX + 10) + "px";
    ghost.style.top  = (touch.clientY + 10) + "px";

    /* LIVE TARGET HIGHLIGHT */

    document.querySelectorAll("[data-day]").forEach(el=>{
        el.classList.remove("drop-target");
    });

    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const target = el?.closest("[data-day]");

    if(target){
        target.classList.add("drop-target");
    }

},{ passive:false });

/* MOBILE SAFETY CLEANUP */

document.addEventListener("touchend",(e)=>{
    clearTimeout(holdTimer);

    if(!longPressActive){
        return; // treat as normal tap
    }

    if(!touchDraggingID) return;

    const touch = e.changedTouches[0];
    const el = document.elementFromPoint(touch.clientX, touch.clientY);

    const dayContainer = el?.closest("[data-day]");

    if(dayContainer){

        changeHistoryEntry(touchDraggingID, dayContainer.dataset.day);
    }

    /* cleanup */

    const dragging = document.querySelector(".dragging");

    if(dragging){
        dragging.classList.remove("dragging");
    }

    if(ghost){
        ghost.remove();
        ghost=null;
    }

    touchDraggingID = null;

});

userAvatar.onclick = (e) => {

    // prevent click from triggering document click listener
    e.stopPropagation();

    userMenu.style.display =
        userMenu.style.display === "block"
        ? "none"
        : "block";

};

document.addEventListener("click",(e)=>{

if(!userAvatar.contains(e.target) && !userMenu.contains(e.target)){
    userMenu.style.display="none";
}

});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .then(() => console.log("Service Worker Registered"))
    .catch(err => console.log("SW Error", err));
}
    
