/* app.js
   Spin & Earn - demo frontend
   - Connect wallets via Web3Modal + WalletConnect
   - Render a spin wheel and handle spin animation
   - Simulate/prepare on-chain payment (actual tx commented)
*/

/* ===== CONFIG ===== */
const CONFIG = {
  walletconnect: {
    // For WalletConnect v1 provider, use an INFURA ID or other RPC.
    // Replace with your project id if you deploy for public use.
    infuraId: "YOUR_INFURA_ID", // <-- replace with your Infura ID or RPC
    // If you use WalletConnect v2 or other provider, change here.
  },
  network: {
    chainId: 1, // default chain id for ui (1 = mainnet). Use 5 for Goerli/testnet.
    name: "Ethereum Mainnet",
  },
  wheelSegments: [
    { label: "0.005 ETH", value: 0.005 },
    { label: "0.002 ETH", value: 0.002 },
    { label: "Free Spin", value: 0 },
    { label: "0.01 ETH", value: 0.01 },
    { label: "0.0005 ETH", value: 0.0005 },
    { label: "No Win", value: -1 },
    { label: "0.003 ETH", value: 0.003 },
    { label: "Jackpot 0.05 ETH", value: 0.05 },
  ],
  spinDuration: 6000, // ms
};

/* ===== State ===== */
let web3Modal, provider, signer, address, ethersProvider;
let isConnected = false;
let currentPrize = null;

/* ===== DOM ===== */
const connectBtn = document.getElementById("connectBtn");
const disconnectBtn = document.getElementById("disconnectBtn");
const addressEl = document.getElementById("address");
const balanceEl = document.getElementById("balance");
const networkEl = document.getElementById("network");
const walletInfo = document.getElementById("walletInfo");
const spinBtn = document.getElementById("spinBtn");
const feeInput = document.getElementById("feeInput");
const wheelEl = document.getElementById("wheel");
const resultCard = document.getElementById("resultCard");
const prizeText = document.getElementById("prizeText");
const claimBtn = document.getElementById("claimBtn");
const yearSpan = document.getElementById("year");

yearSpan.textContent = new Date().getFullYear();

/* ===== Initialize Web3Modal (WalletConnect + Injected) ===== */
function initWeb3Modal() {
  const providerOptions = {
    walletconnect: {
      package: window.WalletConnectProvider.default,
      options: {
        infuraId: CONFIG.walletconnect.infuraId, // required
      },
    },
    // You can add more providers here (e.g., Portis, Fortmatic)
  };

  web3Modal = new window.Web3Modal.default({
    cacheProvider: false,
    providerOptions,
    theme: "dark",
  });
}

/* ===== Connect / Disconnect ===== */
async function connectWallet() {
  try {
    const instance = await web3Modal.connect();
    provider = instance;
    ethersProvider = new ethers.providers.Web3Provider(provider);
    signer = ethersProvider.getSigner();
    address = await signer.getAddress();
    isConnected = true;

    // listen for accounts change
    provider.on &&
      provider.on("accountsChanged", (accounts) => {
        if (accounts.length === 0) {
          disconnectWallet();
        } else {
          address = accounts[0];
          addressEl.textContent = shorten(address);
          refreshBalance();
        }
      });

    provider.on &&
      provider.on("chainChanged", (chainId) => {
        // refresh chain info
        refreshNetwork();
        refreshBalance();
      });

    updateUIOnConnect();
  } catch (err) {
    console.error("connect error", err);
    alert("Wallet connection failed or was canceled.");
  }
}

async function disconnectWallet() {
  try {
    // For some providers you must call .disconnect()
    if (provider && provider.close) {
      await provider.close();
    }
  } catch (e) {}
  provider = null;
  ethersProvider = null;
  signer = null;
  address = null;
  isConnected = false;
  updateUIOnDisconnect();
}

/* ===== UI updates ===== */
function updateUIOnConnect() {
  connectBtn.style.display = "none";
  disconnectBtn.style.display = "inline-block";
  walletInfo.style.display = "block";
  addressEl.textContent = shorten(address);
  refreshNetwork();
  refreshBalance();
  spinBtn.disabled = false;
}

function updateUIOnDisconnect() {
  connectBtn.style.display = "inline-block";
  disconnectBtn.style.display = "none";
  walletInfo.style.display = "none";
  addressEl.textContent = "—";
  balanceEl.textContent = "—";
  networkEl.textContent = "—";
  spinBtn.disabled = true;
}

/* ===== Helpers ===== */
function shorten(addr) {
  if (!addr) return "—";
  return addr.slice(0, 6) + "..." + addr.slice(-4);
}

async function refreshBalance() {
  if (!ethersProvider || !address) return;
  try {
    const balance = await ethersProvider.getBalance(address);
    balanceEl.textContent =
      Number(ethers.utils.formatEther(balance)).toFixed(6) + " ETH";
  } catch (e) {
    balanceEl.textContent = "—";
  }
}

async function refreshNetwork() {
  if (!ethersProvider) return;
  try {
    const net = await ethersProvider.getNetwork();
    networkEl.textContent = `${net.name} (${net.chainId})`;
  } catch (e) {
    networkEl.textContent = "—";
  }
}

/* ===== Wheel Rendering & Spin Logic ===== */
function buildWheel() {
  // Clear
  wheelEl.innerHTML = "";

  const segments = CONFIG.wheelSegments;
  const segmentCount = segments.length;
  const slice = 360 / segmentCount;

  // Create labels rotated into place
  segments.forEach((seg, i) => {
    const angle = i * slice;
    const label = document.createElement("div");
    label.className = "segment-label";
    label.style.transform = `rotate(${
      angle + slice / 2
    }deg) translate(-8px, -50%)`;
    label.style.left = "50%";
    label.style.top = "50%";
    label.textContent = seg.label;
    wheelEl.appendChild(label);
  });
}

function getPrizeFromAngle(finalAngle) {
  // finalAngle is rotation degrees (0..360); pointer at top (0deg). We need which segment is at pointer
  // Normalize so 0 points at first segment center and increase clockwise
  const segments = CONFIG.wheelSegments;
  const slice = 360 / segments.length;

  // pointer at top corresponds to 270deg in CSS (because rotation rotates clockwise). Adjust:
  // We'll map angle to [0,360)
  let a = (360 - (finalAngle % 360) + slice / 2) % 360;
  const idx = Math.floor(a / slice) % segments.length;
  return segments[idx];
}

function spinWheel() {
  // disable spin button
  spinBtn.disabled = true;
  resultCard.style.display = "none";
  claimBtn.disabled = true;

  const spins = Math.floor(Math.random() * 4) + 4; // 4..7 full spins
  const randomExtra = Math.random() * 360;
  const finalRotation = spins * 360 + randomExtra;

  // Animate via CSS transform
  wheelEl.style.transition = `transform ${CONFIG.spinDuration}ms cubic-bezier(.12,.95,.26,1)`;
  wheelEl.style.transform = `rotate(${finalRotation}deg)`;

  // when finished
  setTimeout(() => {
    // calculate prize
    const prize = getPrizeFromAngle(finalRotation);
    currentPrize = prize;
    showResult(prize);
    // reset transform but keep visual place for repeated spins:
    wheelEl.style.transition = "none";
    // reduce finalRotation mod 360 to keep angle consistent across spins (avoid overflow)
    const keptRotation = finalRotation % 360;
    wheelEl.style.transform = `rotate(${keptRotation}deg)`;
    spinBtn.disabled = false;
    claimBtn.disabled = false;
  }, CONFIG.spinDuration + 50);
}

function showResult(prize) {
  resultCard.style.display = "block";
  if (prize.value === -1) {
    prizeText.textContent = `${prize.label} — Better luck next time!`;
  } else if (prize.value === 0) {
    prizeText.textContent = `${prize.label} — You earned a free spin!`;
  } else {
    prizeText.textContent = `${prize.label} (${prize.value} ETH)`;
  }
}

/* ===== Claim / Payout (SIMULATION) ===== */
async function claimPrize() {
  if (!currentPrize) return;
  // Example approaches:
  // 1) Off-chain: record user's win in your backend and send token/airdrop later.
  // 2) On-chain: call your smart contract to mint/transfer reward, or send ETH from a house account.
  // 3) Use meta-transactions or relayers.
  //
  // Below is a *simulated* claim flow. The code demonstrates how you would prepare a transaction
  // from the connected wallet (if desired). In many designs, the contract will send rewards to the user,
  // not the user sending funds. So adjust accordingly.

  if (currentPrize.value === -1) {
    alert("No reward to claim for this spin.");
    return;
  }

  if (currentPrize.value === 0) {
    alert("Free spin awarded! Click Spin Now to use it.");
    return;
  }

  // ----- SIMULATION: ask user to confirm a small tx (commented) -----
  try {
    // Example: user pays a fee (not recommended for reward payout). Usually the dApp
    // would call your contract that sends rewards to the user instead.
    const feeEth = feeInput.value || "0";
    const feeWei = ethers.utils.parseEther(String(feeEth));

    // Example to send a small transaction from the user's wallet (uncomment to enable)
    /*
    const tx = await signer.sendTransaction({
      to: "0xSomeRecipientOrContractAddress",  // <- replace with target contract or merchant address
      value: feeWei
    });
    await tx.wait();
    alert("Transaction sent! TxHash: " + tx.hash);
    */

    // For demo we'll just show a success message:
    alert(
      `(Demo) Claim processed for ${currentPrize.label}. In production you would call your contract here.`
    );
    // After claim, reset prize
    currentPrize = null;
    resultCard.style.display = "none";
    claimBtn.disabled = true;
  } catch (err) {
    console.error("claim error", err);
    alert("Claim failed / canceled.");
  }
}

/* ===== Event Listeners ===== */
connectBtn.addEventListener("click", connectWallet);
disconnectBtn.addEventListener("click", disconnectWallet);
spinBtn.addEventListener("click", () => {
  if (!isConnected) {
    alert("Please connect your wallet first.");
    return;
  }
  spinWheel();
});
claimBtn.addEventListener("click", () => {
  if (!isConnected) {
    alert("Please connect your wallet first.");
    return;
  }
  claimPrize();
});

/* ===== Init on load ===== */
(function init() {
  initWeb3Modal();
  buildWheel();

  // Expose some debug on window (dev only)
  window.SpinEarn = {
    CONFIG,
    connectWallet,
    disconnectWallet,
    spinWheel,
  };

  // If provider cached or auto-connect desired, you can call connectWallet() here.

  // small UI polish: show connect state if available
  updateUIOnDisconnect();
})();
