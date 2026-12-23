const SUPABASE_URL = 'https://tlngsxgivvbxhtojihzu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRsbmdzeGdpdnZieGh0b2ppaHp1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5NjM3MjYsImV4cCI6MjA5MjUzOTcyNn0.wIBL6jU2pezmZ88RuL18_NLnnckIMzMaNcfQXXOY_eA';

// password-recovery links land here with tokens (or an error) in the hash;
// read it before supabase-js consumes it
const authHashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
let recoveryPending = authHashParams.get('type') === 'recovery';
let isRecovery = false;
const recoveryLinkError = authHashParams.get('error_code') || authHashParams.get('error');

// Invite links land with ?invite=CODE. Stash the code (it must survive
// sign-up/sign-in) and strip it from the URL so a reload doesn't
// redeem twice; redeemPendingInvite() claims it once signed in.
(function capturePendingInvite() {
    try {
        const params = new URLSearchParams(window.location.search);
        const code = params.get('invite');
        if (!code) return;
        localStorage.setItem('mapper-pending-invite', code.trim().toUpperCase());
        params.delete('invite');
        const qs = params.toString();
        history.replaceState(null, '', window.location.pathname
            + (qs ? `?${qs}` : '') + window.location.hash);
    } catch (e) { /* storage unavailable: code stays in the URL */ }
})();

function clearAuthHash() {
    history.replaceState(null, '', window.location.pathname + window.location.search);
}

function showRecoveryForm() {
    isRecovery = true;
    document.getElementById('auth-title').textContent = 'Set new password';
    document.getElementById('auth-username-field').classList.add('hidden');
    document.getElementById('auth-email-field').classList.add('hidden');
    document.getElementById('auth-password-label').textContent = 'New password';
    document.getElementById('auth-password').autocomplete = 'new-password';
    document.getElementById('auth-password').value = '';
    document.getElementById('auth-submit').textContent = 'Set password';
    document.getElementById('auth-back').classList.add('hidden');
    document.getElementById('auth-cancel').classList.remove('hidden');
    document.getElementById('auth-forgot').style.display = 'none';
    document.getElementById('auth-toggle').style.display = 'none';
    document.getElementById('auth-error').style.color = '';
    document.getElementById('auth-error').textContent = '';
    document.getElementById('auth-screen').style.display = 'flex';
}

function showExpiredRecoveryLink() {
    recoveryPending = false;
    isRecovery = false;
    clearAuthHash();
    document.getElementById('auth-back').classList.remove('hidden');
    document.getElementById('auth-cancel').classList.add('hidden');
    document.getElementById('auth-screen').style.display = 'flex';
    document.getElementById('auth-error').textContent =
        'That reset link has expired or was already used. Enter your email and tap Forgot password for a new one.';
}

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let tracker = null;
let currentProfile = null;
// profile
async function loadProfile(userId) {
    try {
        const timeoutPromise = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Profile query timeout')), 3000)
        );
        
        const queryPromise = (async () => {
            const result = await sb.from('profiles').select('*').eq('id', userId).single();
            return result;
        })();
        
        const { data, error } = await Promise.race([queryPromise, timeoutPromise]);
        
        if (error) {
            let pendingUsername = null;
            try { pendingUsername = localStorage.getItem('mapper-pending-username'); } catch (e) {}
            const username = pendingUsername || 'User';
            const { error: createError } = await sb.from('profiles').insert({
                id: userId,
                username,
                color: '#ffffff'
            });
            if (createError) {
                return null;
            }
            try { localStorage.removeItem('mapper-pending-username'); } catch (e) {}
            return { id: userId, username, color: '#ffffff' };
        }
        return data;
    } catch (e) {
        return null;
    }
}

// Very dark circle colours (black especially) vanish against the
// dark fog; they get a light halo/ring wherever circles render.
function isDarkColor(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255)
        + 0.114 * (n & 255)) / 255;
    return lum < 0.16;
}
// Never auto-zoom in: every programmatic move pans/centres at the
// current zoom. Only the user's own zoom controls/pinch change it
// (plus the one initial centering on first location fix).
function panMapTo(map, latlng, animate = true) {
    if (!map) return;
    if (animate) map.flyTo(latlng, map.getZoom(), { duration: 0.55 });
    else map.panTo(latlng, { animate: false });
}
function getContrastColor(hex) {
    if (!hex || hex.length < 7) return '#000';
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    return (r*0.299 + g*0.587 + b*0.114) > 150 ? '#000' : '#fff';
}

function updateProfileButton(profile) {
    if (typeof tracker !== 'undefined' && tracker) tracker.setMarkerProfile(profile);
    const btn = document.getElementById('profile-btn');
    btn.classList.toggle('signed-out', !profile);
    if (!profile) {
        btn.title = 'Sign in';
        btn.setAttribute('aria-label', 'Sign in');
        btn.style.display = 'flex';
        btn.style.background = '#1d6a43';
        btn.style.color = '#fff';
        const img = document.getElementById('profile-avatar');
        const initials = document.getElementById('profile-initials');
        img.style.display = 'none';
        initials.textContent = 'Sign in';
        initials.style.display = 'block';
        return;
    }
    btn.title = 'Profile';
    btn.setAttribute('aria-label', 'Profile');
    btn.style.display = 'flex';
    const img = document.getElementById('profile-avatar');
    const initials = document.getElementById('profile-initials');
    btn.style.background = profile.color || '#ffffff';
    btn.style.color = getContrastColor(profile.color || '#ffffff');
    if (profile.avatar_url) {
        img.src = profile.avatar_url;
        img.style.display = 'block';
        initials.style.display = 'none';
    } else {
        img.style.display = 'none';
        initials.textContent = (profile.username || '?')[0].toUpperCase();
        initials.style.display = 'block';
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    document.getElementById('profile-modal').style.display = 'none';
    document.getElementById('add-friend-modal').style.display = 'none';
    document.getElementById('menu-dropdown').classList.add('hidden');

    const {
        data: { session }
    } = await sb.auth.getSession();

    tracker = new MapTracker(session && !recoveryPending ? session.user.id : null, '#ffffff');
    currentProfile = null;
    updateProfileButton(null);
    document.getElementById('app-screen').style.display = 'flex';

    if (recoveryPending && session) {
        // arrived from a password-reset link: set a new password first
        setMapChrome(false);
        showRecoveryForm();
    } else if (recoveryPending || recoveryLinkError) {
        // expired / already-used reset link
        setMapChrome(false);
        showExpiredRecoveryLink();
    } else if (session) {
        document.getElementById('auth-screen').style.display = 'none';
        setMapChrome(true);

        currentProfile = await loadProfile(session.user.id);

        tracker.visitedLocations = [];
        await tracker.loadLocationsFromDB();
        tracker.setColor(currentProfile?.color || '#ffffff');

        updateProfileButton(currentProfile);
        tracker.renderPlaces();
        refreshLocalSurfaces();
        startFriendRequestPolling();
        tracker.startTracking();
        tracker.startBackgroundTracking();
    } else {
        document.getElementById('auth-screen').style.display = 'none';
        setMapChrome(false);
    }
    window.addEventListener('online', () => { if (tracker) tracker.onForegroundResume(); });


// auth
let isSignUp = false;

function setAuthMode(signUp) {
    isSignUp = signUp;
    document.getElementById('auth-title').textContent = isSignUp ? 'Create account' : 'Sign in';
    document.getElementById('auth-submit').disabled = false;
    document.getElementById('auth-submit').textContent = isSignUp ? 'Create account' : 'Sign in';
    document.getElementById('auth-toggle').textContent = isSignUp
        ? 'Have an account? Sign in'
        : 'No account? Create one';
    document.getElementById('auth-username-field').classList.toggle('hidden', !isSignUp);
    document.getElementById('auth-email-field').classList.remove('hidden');
    document.getElementById('auth-password-label').textContent = 'Password';
    document.getElementById('auth-back').classList.remove('hidden');
    document.getElementById('auth-cancel').classList.add('hidden');
    document.getElementById('auth-forgot').style.display = isSignUp ? 'none' : '';
    document.getElementById('auth-toggle').style.display = '';
    document.getElementById('auth-password').autocomplete = isSignUp ? 'new-password' : 'current-password';
    document.getElementById('auth-error').style.color = '';
    document.getElementById('auth-error').textContent = '';
}

function openAuth(signUp = false) {
    if (isRecovery) return;
    setAuthMode(signUp);
    document.getElementById('app-screen').style.display = 'flex';
    document.getElementById('auth-screen').style.display = 'flex';
}

function showGuestMap() {
    if (isRecovery) return;
    setAuthMode(false);
    document.getElementById('auth-screen').style.display = 'none';
    document.getElementById('app-screen').style.display = 'flex';
    setMapChrome(false);
    if (tracker) {
        tracker.showGuestLocationIfGranted();
        if (tracker.map) setTimeout(() => tracker.map.invalidateSize(), 50);
    }
}

async function cancelRecovery() {
    if (!isRecovery && !recoveryPending) return;
    const cancelBtn = document.getElementById('auth-cancel');
    cancelBtn.disabled = true;
    recoveryPending = false;
    isRecovery = false;
    clearAuthHash();
    closeSharePhoto();
    if (tracker) {
        tracker.cancelBubbleEdit();
        tracker.userId = null;
        tracker.loadPrivacyBubbles();
        tracker.renderPrivacyBubbles();
        tracker.visitedLocations = [];
        tracker.friendsLocations = {};
        tracker._lastTrackedLocation = null;
        tracker.stopForegroundTracking();
        await tracker.stopBackgroundTracking();
        tracker.updateMask();
    }
    currentProfile = null;
    updateProfileButton(null);
    setMapChrome(false);
    try {
        await sb.auth.signOut();
    } finally {
        cancelBtn.disabled = false;
        document.getElementById('auth-password').value = '';
        setAuthMode(false);
        document.getElementById('app-screen').style.display = 'flex';
        document.getElementById('auth-screen').style.display = 'flex';
    }
}

function setMapChrome(signedIn) {
    // Friends/Share stay visible for guests; tapping them routes to auth.
    document.getElementById('add-friend-btn').style.display = 'inline-flex';
    document.getElementById('share-map-btn').style.display = 'inline-flex';
    document.getElementById('menu-btn').style.display = 'flex';
    document.getElementById('heatmap-toggle').style.display = 'flex';
    document.getElementById('show-friends-toggle').style.display = 'flex';
    document.getElementById('timestamps-toggle').style.display = 'flex';
    const cap = window.Capacitor;
    const nativeBg = signedIn && cap && cap.isNativePlatform && cap.isNativePlatform()
        && cap.Plugins && cap.Plugins.BackgroundGeolocation;
    document.getElementById('bg-tracking-toggle').style.display = nativeBg ? 'flex' : 'none';
    // Settings is for every signed-in user (privacy bubbles); only the
    // Background tracking toggle inside it is native-only.
    const settingsEl = document.querySelector('.profile-settings');
    if (settingsEl) settingsEl.style.display = signedIn ? '' : 'none';
    if (!signedIn) {
        const badge = document.getElementById('friend-request-badge');
        badge.textContent = '';
        badge.classList.add('hidden');
    }
}

window.setMapperChrome = setMapChrome;
window.openMapperAuth = openAuth;
window.showMapperGuestMap = showGuestMap;
window.cancelMapperRecovery = cancelRecovery;
document.getElementById('auth-back').addEventListener('click', showGuestMap);
document.getElementById('auth-cancel').addEventListener('click', cancelRecovery);
document.getElementById('auth-toggle').addEventListener('click', () => setAuthMode(!isSignUp));

document.getElementById('auth-submit').addEventListener('click', async () => {
    if (isRecovery) {
        const newPassword = document.getElementById('auth-password').value;
        const errEl = document.getElementById('auth-error');
        errEl.textContent = '';
        if (!newPassword || newPassword.length < 6) {
            errEl.textContent = 'Please enter a new password (at least 6 characters).';
            return;
        }
        const submitBtn = document.getElementById('auth-submit');
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Setting password';
        const { error } = await sb.auth.updateUser({ password: newPassword });
        if (error) {
            errEl.textContent = error.message;
            submitBtn.disabled = false;
            submitBtn.textContent = 'Set password';
            return;
        }
        recoveryPending = false;
        isRecovery = false;
        clearAuthHash();
        errEl.style.color = 'var(--primary)';
        errEl.textContent = 'Password updated. Signing you in…';
        setTimeout(() => window.location.reload(), 1000);
        return;
    }

    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const username = document.getElementById('auth-username').value.trim();
    const errEl = document.getElementById('auth-error');
    errEl.textContent = '';

    if (!email || !password) { errEl.textContent = 'Please enter your email and password.'; return; }
    if (isSignUp && !username) { errEl.textContent = 'Please choose a username (you can change it later).'; return; }

    const submitBtn = document.getElementById('auth-submit');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span>' +
        (isSignUp ? 'Creating account' : 'Signing in');
    try {
        if (isSignUp) {
            const { data, error } = await sb.auth.signUp({
                email, password,
                options: { data: { username } }
            });
            if (error) { errEl.textContent = error.message; return; }
            if (!data.user) { errEl.textContent = 'Check your email to confirm your account, then sign in.'; return; }
            // keep the chosen username for profile creation, in case email
            // confirmation means the profile is only made on first sign-in
            try { localStorage.setItem('mapper-pending-username', username); } catch (e) {}
            if (!data.session) {
                errEl.textContent = 'Check your email to confirm your account, then sign in.';
                return;
            }
            const { error: profileError } = await sb.from('profiles')
                .upsert({ id: data.user.id, username, color: '#ffffff' },
                        { onConflict: 'id', ignoreDuplicates: true });
            if (profileError) {
                errEl.textContent = 'Account created but profile setup failed. Please try signing in.';
                return;
            }
        } else {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) { errEl.textContent = error.message; return; }
        }
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = isSignUp ? 'Create account' : 'Sign in';
    }
});

document.getElementById('auth-forgot').addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const errEl = document.getElementById('auth-error');
    if (!email) { errEl.textContent = 'Enter your email above, then tap Forgot password.'; return; }
    const btn = document.getElementById('auth-forgot');
    btn.disabled = true;
    try {
        const { error } = await sb.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.href.split(/[?#]/)[0]
        });
        // Supabase rejects some addresses (e.g. role addresses like
        // admin@…) on the reset path even though sign-in accepts them;
        // don't report those as an invalid sign-in email.
        errEl.textContent = !error
            ? 'Password reset email sent — check your inbox.'
            : (error.code === 'email_address_invalid'
                ? 'Password reset by email is not available for this address. Sign in with your password instead.'
                : error.message);
    } finally {
        btn.disabled = false;
    }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
    document.getElementById('profile-modal').style.display = 'none';
    document.getElementById('auth-screen').style.display = 'none';
    closeSharePhoto();
    if (tracker) {
        tracker.cancelBubbleEdit();
        tracker.stopForegroundTracking();
        await tracker.stopBackgroundTracking();
        tracker.userId = null;
        tracker.loadPrivacyBubbles();
        tracker.renderPrivacyBubbles();
        tracker.visitedLocations = [];
        tracker.friendsLocations = {};
        tracker._lastTrackedLocation = null;
        tracker.setColor('#ffffff');
        tracker.updateMask();
    }
    currentProfile = null;
    resetSignedOutUi();
    updateProfileButton(null);
    setMapChrome(false);
    await sb.auth.signOut();
    setMapChrome(false);
    if (tracker) tracker.showGuestLocationIfGranted();
});

function openProfileModal() {
    document.getElementById('profile-modal').style.display = 'flex';
    document.getElementById('profile-username').value = currentProfile?.username || '';
    document.getElementById('profile-color').value = currentProfile?.color || '#ffffff';
    document.getElementById('profile-status').textContent = '';

    const modalImg = document.getElementById('modal-avatar-img');
    const modalInitials = document.getElementById('modal-avatar-initials');
    const avatarPreview = document.getElementById('avatar-preview');
    
    const userColor = currentProfile?.color || '#9ed3af';
    avatarPreview.style.background = userColor;
    avatarPreview.style.color = getContrastColor(userColor);
    
    if (currentProfile?.avatar_url) {
        modalImg.src = currentProfile.avatar_url;
        modalImg.style.display = 'block';
        modalInitials.style.display = 'none';
    } else {
        modalImg.style.display = 'none';
        modalInitials.textContent = (currentProfile?.username || '?')[0].toUpperCase();
        modalInitials.style.display = 'block';
    }

    if (tracker) tracker.renderPrivacyBubbleList();
    renderSharingSettings();
    renderSkinPicker();
    renderBgDiagnostics();

    const note = document.getElementById('username-note');
    const usernameInput = document.getElementById('profile-username');
    const saveUsernameBtn = document.getElementById('save-username');
    note.textContent = '';
    usernameInput.disabled = false;
    saveUsernameBtn.disabled = false;
}
// MapTracker (outside this scope) reopens Profile after saving a bubble
window.openMapperProfile = openProfileModal;

document.getElementById('profile-btn').addEventListener('click', () => {
    if (currentProfile) {
        openProfileModal();
    } else {
        openAuth(false);
    }
});

// No coordinates readout: the round location button is the only
// affordance — tap to show/recenter on my location.
document.getElementById('recenter-btn').addEventListener('click', () => {
    if (!tracker) return;
    if (tracker.currentMarker) tracker.recenterOnLocation();
    else if (tracker.userId) tracker.startTracking();
    else tracker.requestGuestLocation();
});

document.getElementById('close-profile').addEventListener('click', () => {
    document.getElementById('profile-modal').style.display = 'none';
});

// menu button
const menuBtn = document.getElementById('menu-btn');
const menuDropdown = document.getElementById('menu-dropdown');
if (menuBtn && menuDropdown) {
    menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        menuDropdown.classList.toggle('hidden');
    });
    menuBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            menuDropdown.classList.toggle('hidden');
        }
    });
    document.addEventListener('click', (e) => {
        if (e.target !== menuBtn && !menuDropdown.contains(e.target)) {
            menuDropdown.classList.add('hidden');
        }
    });
}

// heatmap slider toggle
let heatmapEnabled = false;
const heatmapToggle = document.getElementById('heatmap-toggle');
const heatmapSlider = document.getElementById('heatmap-slider');
const heatmapStatus = document.getElementById('heatmap-status');
if (heatmapToggle && heatmapSlider && heatmapStatus) {
    heatmapToggle.addEventListener('click', (e) => {
        // clicking the checkbox itself already toggled it natively
        if (e.target !== heatmapSlider) heatmapSlider.checked = !heatmapSlider.checked;
        heatmapEnabled = heatmapSlider.checked;
        heatmapStatus.textContent = heatmapEnabled ? 'ON' : 'OFF';
        if (tracker) tracker.setHeatmapEnabled(heatmapEnabled);
    });
}

// show friends toggle
let showFriendsEnabled = false;
let friendsLoadInProgress = false;
const showFriendsToggle = document.getElementById('show-friends-toggle');
const showFriendsSlider = document.getElementById('show-friends-slider');
const showFriendsStatus = document.getElementById('show-friends-status');
if (showFriendsToggle && showFriendsSlider && showFriendsStatus) {
    showFriendsToggle.addEventListener('click', async (e) => {
        if (!currentProfile) {
            showFriendsSlider.checked = false;
            showFriendsEnabled = false;
            showFriendsStatus.textContent = 'OFF';
            menuDropdown.classList.add('hidden');
            openAuth(false);
            return;
        }
        if (e.target !== showFriendsSlider) showFriendsSlider.checked = !showFriendsSlider.checked;
        showFriendsEnabled = showFriendsSlider.checked;
        showFriendsStatus.textContent = showFriendsEnabled ? 'ON' : 'OFF';
        
        if (showFriendsEnabled && tracker) {
            if (friendsLoadInProgress) return;
            friendsLoadInProgress = true;
            await tracker.loadFriendsLocations();
            friendsLoadInProgress = false;
        } else if (!showFriendsEnabled && tracker) {
            tracker.clearFriendsLocations();
        }
    });
}

// timestamps toggle
let timestampsEnabled = false;
const timestampsToggle = document.getElementById('timestamps-toggle');
const timestampsSlider = document.getElementById('timestamps-slider');
const timestampsStatus = document.getElementById('timestamps-status');
if (timestampsToggle) {
    timestampsToggle.addEventListener('click', (e) => {
        if (e.target !== timestampsSlider) timestampsSlider.checked = !timestampsSlider.checked;
        timestampsEnabled = timestampsSlider.checked;
        timestampsStatus.textContent = timestampsEnabled ? 'ON' : 'OFF';
    });
}

// background tracking toggle (native app only; stays hidden on web)
const bgToggle = document.getElementById('bg-tracking-toggle');
const bgSlider = document.getElementById('bg-tracking-slider');
const bgStatus = document.getElementById('bg-tracking-status');
if (bgToggle && bgSlider && bgStatus) {
    const cap = window.Capacitor;
    const native = cap && cap.isNativePlatform && cap.isNativePlatform()
        && cap.Plugins && cap.Plugins.BackgroundGeolocation;
    if (native) {
        bgToggle.style.display = currentProfile ? 'flex' : 'none';
        bgSlider.checked = localStorage.getItem('mapper-bg-tracking') !== 'off';
        bgStatus.textContent = bgSlider.checked ? 'ON' : 'OFF';
        bgToggle.addEventListener('click', async (e) => {
            if (!currentProfile) {
                openAuth(false);
                return;
            }
            if (e.target !== bgSlider) bgSlider.checked = !bgSlider.checked;
            bgStatus.textContent = bgSlider.checked ? 'ON' : 'OFF';
            localStorage.setItem('mapper-bg-tracking', bgSlider.checked ? 'on' : 'off');
            if (!tracker) return;
            if (bgSlider.checked) tracker.startBackgroundTracking();
            else await tracker.stopBackgroundTracking();
        });
    }
}

// privacy bubbles (Profile → Settings)
document.getElementById('add-privacy-bubble').addEventListener('click', () => {
    if (tracker && currentProfile) tracker.startBubbleEdit();
});
const showBubblesToggle = document.getElementById('show-bubbles-toggle');
const showBubblesSlider = document.getElementById('show-bubbles-slider');
const showBubblesStatus = document.getElementById('show-bubbles-status');
if (showBubblesToggle && showBubblesSlider) {
    showBubblesToggle.addEventListener('click', (e) => {
        if (e.target !== showBubblesSlider) showBubblesSlider.checked = !showBubblesSlider.checked;
        try {
            localStorage.setItem('mapper-show-bubbles', showBubblesSlider.checked ? 'on' : 'off');
        } catch (err) { /* storage unavailable */ }
        if (showBubblesStatus) showBubblesStatus.textContent = showBubblesSlider.checked ? 'ON' : 'OFF';
        if (tracker) tracker.renderPrivacyBubbles();
    });
}
document.getElementById('bubble-radius').addEventListener('input', (e) => {
    if (!tracker || !tracker.editingBubble) return;
    tracker.editingBubble.radius = Number(e.target.value);
    tracker.updateBubbleDraft();
});
document.getElementById('bubble-cancel').addEventListener('click', () => {
    if (tracker) tracker.cancelBubbleEdit();
    openProfileModal();
});
document.getElementById('bubble-save').addEventListener('click', async (e) => {
    if (!tracker) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try { await tracker.saveBubbleEdit(); }
    finally { btn.disabled = false; }
});

// add friend
document.getElementById('add-friend-btn').addEventListener('click', async () => {
    if (currentProfile) {
        await openFriendsModal();
    } else {
        openAuth(false);
    }
});

document.getElementById('close-add-friend').addEventListener('click', () => {
    document.getElementById('add-friend-modal').style.display = 'none';
});

document.getElementById('tab-add-request').addEventListener('click', () => {
    switchFriendTab('add-request');
});
document.getElementById('tab-requests').addEventListener('click', () => {
    switchFriendTab('requests');
});
document.getElementById('tab-friends-list').addEventListener('click', () => {
    switchFriendTab('friends-list');
});

function switchFriendTab(tabName) {
    const panel = document.getElementById('add-friend-panel');
    const startHeight = panel ? panel.getBoundingClientRect().height : 0;
    document.querySelectorAll('.friend-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.friend-tab-content').forEach(content => content.classList.remove('active'));
    
    if (tabName === 'add-request') {
        document.getElementById('tab-add-request').classList.add('active');
        document.getElementById('send-request-section').classList.add('active');
    } else if (tabName === 'requests') {
        document.getElementById('tab-requests').classList.add('active');
        document.getElementById('requests-section').classList.add('active');
    } else if (tabName === 'friends-list') {
        document.getElementById('tab-friends-list').classList.add('active');
        document.getElementById('friends-list-section').classList.add('active');
    }
    // resize the sheet to the new tab's content instead of a fixed height
    if (panel && startHeight && panel.offsetParent !== null) {
        panel.style.height = 'auto';
        const endHeight = panel.getBoundingClientRect().height;
        if (Math.abs(endHeight - startHeight) > 2 &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            panel.style.height = `${startHeight}px`;
            panel.style.overflow = 'hidden';
            requestAnimationFrame(() => {
                panel.style.transition = 'height 0.22s ease';
                panel.style.height = `${endHeight}px`;
                setTimeout(() => {
                    panel.style.transition = '';
                    panel.style.height = 'auto';
                    panel.style.overflow = '';
                }, 240);
            });
        }
    }
}

let profileModalClickPos = null;
document.getElementById('profile-modal').addEventListener('mousedown', (e) => {
    profileModalClickPos = { x: e.clientX, y: e.clientY };
});
document.getElementById('profile-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('profile-modal')) {
        const endPos = { x: e.clientX, y: e.clientY };
        const distance = Math.sqrt(
            Math.pow(endPos.x - profileModalClickPos.x, 2) + 
            Math.pow(endPos.y - profileModalClickPos.y, 2)
        );
        if (distance < 5) {
            document.getElementById('profile-modal').style.display = 'none';
        }
    }
});

let addFriendModalClickPos = null;
document.getElementById('add-friend-modal').addEventListener('mousedown', (e) => {
    addFriendModalClickPos = { x: e.clientX, y: e.clientY };
});
document.getElementById('add-friend-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('add-friend-modal')) {
        const endPos = { x: e.clientX, y: e.clientY };
        const distance = Math.sqrt(
            Math.pow(endPos.x - addFriendModalClickPos.x, 2) + 
            Math.pow(endPos.y - addFriendModalClickPos.y, 2)
        );
        if (distance < 5) {
            document.getElementById('add-friend-modal').style.display = 'none';
        }
    }
});

let authScreenClickPos = null;
document.getElementById('auth-screen').addEventListener('mousedown', (e) => {
    authScreenClickPos = { x: e.clientX, y: e.clientY };
});
document.getElementById('auth-screen').addEventListener('click', (e) => {
    if (e.target === document.getElementById('auth-screen')) {
        const endPos = { x: e.clientX, y: e.clientY };
        const distance = Math.sqrt(
            Math.pow(endPos.x - authScreenClickPos.x, 2) + 
            Math.pow(endPos.y - authScreenClickPos.y, 2)
        );
        if (distance < 5 && !isRecovery) {
            showGuestMap();
        }
    }
});

document.getElementById('save-username').addEventListener('click', async () => {
    const newUsername = document.getElementById('profile-username').value.trim();
    const statusEl = document.getElementById('profile-status');
    if (!newUsername) { statusEl.textContent = 'Username cannot be empty.'; return; }
    const { data: sessionData } = await sb.auth.getSession();
    const { error } = await sb.from('profiles').update({
        username: newUsername,
        username_changed_at: new Date().toISOString()
    }).eq('id', sessionData.session.user.id);
    if (error) {
        statusEl.textContent = error.message.includes('unique') ? 'Username already taken.' : error.message;
    } else {
        currentProfile.username = newUsername;
        currentProfile.username_changed_at = new Date().toISOString();
        statusEl.textContent = 'Username saved!';
        updateProfileButton(currentProfile);
        openProfileModal();
    }
});

document.getElementById('save-color').addEventListener('click', async () => {
    const newColor = document.getElementById('profile-color').value;
    const statusEl = document.getElementById('profile-status');
    const { data: sessionData } = await sb.auth.getSession();
    const { error } = await sb.from('profiles').update({ color: newColor }).eq('id', sessionData.session.user.id);
    if (error) { statusEl.textContent = error.message; return; }
    currentProfile.color = newColor;
    statusEl.textContent = 'Colour saved!';
    updateProfileButton(currentProfile);
    if (tracker) tracker.setColor(newColor);
});

document.getElementById('send-friend-request').addEventListener('click', async () => {
    const toUsername = document.getElementById('friend-username').value.trim();
    const statusEl = document.getElementById('friend-status');
    
    if (!toUsername) {
        statusEl.textContent = 'Please enter a username';
        return;
    }
    
    const result = await sendFriendRequest(currentProfile.id, toUsername);
    
    if (result.error) {
        statusEl.style.color = '#f44336';
        statusEl.textContent = result.error;
    } else {
        statusEl.style.color = '#4CAF50';
        statusEl.textContent = 'Request sent!';
        document.getElementById('friend-username').value = '';
        setTimeout(() => {
            openFriendsModal();
        }, 500);
    }
});

document.getElementById('avatar-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];

    if (!file) return;
    const statusEl = document.getElementById('profile-status');
    if (!file.type.startsWith('image/')) { statusEl.textContent = 'Please choose an image file.'; e.target.value = ''; return; }
    if (file.size > 5 * 1024 * 1024) { statusEl.textContent = 'Image must be under 5 MB.'; e.target.value = ''; return; }
    statusEl.textContent = 'Uploading...';
    const { data: sessionData } = await sb.auth.getSession();
    const userId = sessionData.session.user.id;
    const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    const path = `${userId}/avatar.${ext}`;
    const { error: uploadError } = await sb.storage.from('avatars').upload(path, file, { upsert: true });

    if (uploadError) { 
        statusEl.textContent = uploadError.message; 
        return; 
    }
    
    const { data: urlData } = sb.storage.from('avatars').getPublicUrl(path);
    const avatarUrl = urlData.publicUrl + '?t=' + Date.now();
    const { error: updateError } = await sb.from('profiles').update({ avatar_url: avatarUrl }).eq('id', userId);

    if (updateError) { 
        statusEl.textContent = updateError.message; 
        return; 
    }

    currentProfile.avatar_url = avatarUrl;
    statusEl.textContent = 'Photo updated!';
    updateProfileButton(currentProfile);
    openProfileModal();
});

});

// map
class MapTracker {
    constructor(userId, color) {
        this.userId = userId;
        this.color = color || '#ffffff';
        this.map = null;
        this.watchId = null;
        this.guestWatchId = null;
        this._guestLocationRequested = false;
        this._zoomAnimating = false;
        this._maskPadX = 0;
        this._maskPadY = 0;
        this.currentMarker = null;
        this.markerProfile = null;
        this._maskOriginLatLng = null;
        this._maskZoom = null;
        this.visitedLocations = [];
        this.friendsLocations = {}; // {friendId: {color, locations: []}}
        this.maskCanvas = null;
        this.pendingSave = new Set();
        this.bgWatcherId = null;
        this._bgStarting = null;
        this._flushInFlight = null;
        this._flushAgain = false;
        this._maskDirty = false;
        this.heatmapEnabled = false;
        this._lastTrackedLocation = null;
        this.privacyBubbles = [];
        this._bubblesLoadedFor = undefined;
        this.bubbleLayer = null;
        this.editingBubble = null; // draft {id|null, name, lat, lng, radius}
        this.friendIconLayer = null;
        this.placeLayer = null;
        this.noteLayer = null;
        this.placeMode = null; // 'favourites' | 'wantToGo' while tap-to-add is armed
        this._mapPlaceLatLng = null;
        this._draftCircle = null;
        this._draftMarker = null;
        this.loadPrivacyBubbles();
        this.init();
    }

    async init() {
        document.getElementById('map-loading').style.display = 'flex';
        try {
            await new Promise(resolve => setTimeout(resolve, 100));
            this.setupMap();
            await this.loadLocationsFromDB();
            if (this.userId) this.startTracking();
            else if (this._guestLocationWhenReady) this.requestGuestLocation();
            else if (!recoveryPending) this.showGuestLocationIfGranted();
        } finally {
            document.getElementById('map-loading').style.display = 'none';
        }
    }

    setColor(color) {
        this.color = color;
        this.updateMask();
    }

    setHeatmapEnabled(enabled) {
        this.heatmapEnabled = enabled;
        this.updateMask();
    }

    setupMap() {
        try {
            // worldCopyJump keeps centre/markers/fog in one world copy when
            // dragging around the globe, instead of drifting apart
            this.map = L.map('map', { zoomControl: false, worldCopyJump: true }).setView([20, 0], 2);
            const fogPane = this.map.createPane('fogPane');
            fogPane.style.zIndex = 450; // above tiles/overlay, below markers (600)
            fogPane.style.pointerEvents = 'none';
            this.setupZoomButtons();
            this.map.attributionControl.setPrefix(false);
            
            L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
                maxZoom: 17,
                // OpenTopoMap sends Access-Control-Allow-Origin: *, so
                // CORS tiles keep the share-photo export canvas untainted
                crossOrigin: true,
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)'
            }).addTo(this.map);

            this.createMaskOverlay();
            this.updateMask();
            this.bubbleLayer = L.layerGroup().addTo(this.map);
            this.renderPrivacyBubbles();
            this.placeLayer = L.layerGroup().addTo(this.map);
            this.noteLayer = L.layerGroup().addTo(this.map);
            renderNoteMarkers();
            this.friendIconLayer = L.layerGroup().addTo(this.map);
            this.renderPlaces();
            this.renderFriendIcons();
            this.map.on('click', (e) => {
                hideMapPlaceMenu();
                if (this.editingBubble) {
                    this.editingBubble.lat = e.latlng.lat;
                    this.editingBubble.lng = e.latlng.lng;
                    this.updateBubbleDraft();
                    return;
                }
                if (this.placeMode && this.userId) {
                    const kind = this.placeMode;
                    this.setPlaceMode(null);
                    this.addPlace(kind, formatCoords(e.latlng.lat, e.latlng.lng),
                        e.latlng.lat, e.latlng.lng);
                    openPlacesPanel();
                    return;
                }
                if (document.body.classList.contains('share-mode')) return;
                const slider = document.getElementById('show-friends-slider');
                if (slider && slider.checked) {
                    const hit = this.findFriendDotAt(e.containerPoint);
                    if (hit) { openDotCard(hit); return; }
                }
                closeDotCard();
                if (this.userId) {
                    const near = nearestNote(e.latlng.lat, e.latlng.lng, 150);
                    if (near) { openNoteView(near.id); return; }
                    const own = this.findOwnDotAt(e.containerPoint);
                    if (own) openNoteEditor({ lat: own.lat, lng: own.lng,
                        placeName: formatCoords(own.lat, own.lng) });
                }
            });
            // Long-press / right-click: add a place at that spot.
            this.map.on('contextmenu', (e) => {
                if (!this.userId || this.editingBubble ||
                    document.body.classList.contains('share-mode')) return;
                if (e.originalEvent) e.originalEvent.preventDefault();
                this._mapPlaceLatLng = e.latlng;
                showMapPlaceMenu(e.originalEvent);
            });
            // During pans, translate the oversized fog/bubble canvas with the
            // map instead of repainting it every frame; redraw once at rest
            // (or sooner if a long pan is about to outrun the padding).
            // During animated zoom, scale it with Leaflet's own transition.
            this.map.on('move', () => {
                this.positionTooltip();
                this.updateRecenterButton();
                if (this._zoomAnimating || !this.maskCanvas || !this._maskOriginLatLng) return;
                const origin = this.map.latLngToContainerPoint(this._maskOriginLatLng);
                if (origin.x > -this._maskPadX * 0.25 || origin.y > -this._maskPadY * 0.25 ||
                    origin.x < -this._maskPadX * 1.75 || origin.y < -this._maskPadY * 1.75) {
                    this.updateMask();
                }
            });
            this.map.on('moveend', () => {
                this.positionTooltip();
                this.updateRecenterButton();
                this.updateZoomButtons();
                if (this._zoomAnimating) return;
                this.updateMask(0.75);
            });
            this.map.on('resize', () => {
                this.positionTooltip();
                this.updateRecenterButton();
                if (!this._zoomAnimating) this.updateMask(0.75);
            });
            this.map.on('zoomstart', () => {
                this._zoomStartZoom = this.map.getZoom();
                this._zoomAnimating = true;
                if (this._maskFrame) {
                    cancelAnimationFrame(this._maskFrame);
                    this._maskFrame = null;
                }
            });
            this.map.on('zoomanim', (e) => {
                if (!this.maskCanvas || !this._maskOriginLatLng) return;
                this._zoomAnimating = true;
                const scale = Math.pow(2, e.zoom - (this._maskZoom ?? this.map.getZoom()));
                if (scale < 1) {
                    // A multi-level zoom-out needs more padding than the
                    // usual 75% or the shrinking canvas exposes its edges.
                    const neededPad = Math.min(1.6, (1 / scale - 1) / 2 + 0.05);
                    if (neededPad > (this._maskPadFraction || 0.75) + 0.01) {
                        this.updateMask(neededPad);
                    }
                }
                const offset = this.map._latLngToNewLayerPoint(this._maskOriginLatLng, e.zoom, e.center);
                this.maskCanvas.style.transition = 'transform 0.25s cubic-bezier(0, 0, 0.25, 1)';
                L.DomUtil.setTransform(this.maskCanvas, offset, scale);
                const center = this.map.latLngToContainerPoint(e.center);
                this.positionTooltip({ center, scale: Math.pow(2, e.zoom - (this._zoomStartZoom ?? e.zoom)), animate: true });
            });
            this.map.on('zoomend', () => {
                const tooltip = document.getElementById('friend-tooltip');
                if (tooltip) tooltip.style.transition = 'none';
                this._zoomAnimating = false;
                this.updateMask(0.75);
                this.positionTooltip();
                this.updateRecenterButton();
                this.updateZoomButtons();
            });
            
            setTimeout(() => {
                if (this.map) {
                    this.map.invalidateSize();
                }
            }, 300);
        } catch (e) {
        }
    }

    createMaskOverlay() {
        const mapContainer = document.getElementById('map');
        this.maskCanvas = document.createElement('canvas');
        this.maskCanvas.id = 'location-mask';
        this.maskCanvas.className = 'leaflet-zoom-animated';
        this.maskCanvas.style.cssText = `
            position: absolute; top: 0; left: 0;
            pointer-events: none;
            will-change: transform;
        `;
        // Inside a Leaflet pane, so pan / pinch / inertia move the fog and
        // uncovered circles with the tiles exactly, with no manual sync.
        this.map.getPane('fogPane').appendChild(this.maskCanvas);

        mapContainer.addEventListener('mousemove', (e) => {
        const showFriendsSlider = document.getElementById('show-friends-slider');
        const timestampsSlider = document.getElementById('timestamps-slider');
        const showFriendsEnabled = showFriendsSlider ? showFriendsSlider.checked : false;
        const timestampsEnabled = timestampsSlider ? timestampsSlider.checked : false;
        
        if (!showFriendsEnabled && !timestampsEnabled) { this.hideTooltip(); return; }
        if (!Object.keys(this.friendsLocations).length && !this.visitedLocations.length) { this.hideTooltip(); return; }
        const rect = mapContainer.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let found = null;
        let foundTs = null;
        let foundLatLng = null;

        // Cached zoom-0 projections (see projected0) + one radius for the
        // whole scan: with tens of thousands of circles this runs on every
        // mousemove, so it must not re-project every point twice.
        const scale = Math.pow(2, this.map.getZoom());
        const ref = this.map.project(this.map.containerPointToLatLng(L.point(0, 0)), 0);
        const baseX = -ref.x * scale;
        const baseY = -ref.y * scale;
        const center = this.map.getCenter();
        const pixelRadius = Math.max(1, Math.abs(
            this.map.latLngToContainerPoint(L.latLng(center.lat + 500 / 111320, center.lng)).y -
            this.map.latLngToContainerPoint(center).y));
        const r2 = pixelRadius * pixelRadius;

        const checkLocations = (locations, label) => {
            for (const loc of locations) {
                this.projected0(loc);
                const dx = loc._px0 * scale + baseX - mx;
                if (dx > pixelRadius || dx < -pixelRadius) continue;
                const dy = loc._py0 * scale + baseY - my;
                if (dy > pixelRadius || dy < -pixelRadius) continue;
                if (dx * dx + dy * dy <= r2) {
                    const ll = loc.latlng || loc;
                    found = label;
                    foundTs = loc.ts || null;
                    foundLatLng = L.latLng(ll.lat, ll.lng);
                    return true;
                }
            }
            return false;
        };

        if (showFriendsEnabled) {
            outer: for (const friendId in this.friendsLocations) {
                const friend = this.friendsLocations[friendId];
                if (checkLocations(friend.locations, friend.username || 'Friend')) break outer;
            }
        }

        if (!found && timestampsEnabled) {
            checkLocations(this.visitedLocations, 'me');
        }

        const tooltip = document.getElementById('friend-tooltip');
        if (found) {
            let text = found === 'me' ? '' : found;
            if (timestampsEnabled && foundTs) {
                const d = new Date(foundTs);
                const ts = d.toLocaleString(undefined, {
                    month: 'short', day: 'numeric', year: 'numeric',
                    hour: 'numeric', minute: '2-digit'
                });
                text = text ? `${text} · ${ts}` : ts;
            }
            if (text) {
                this._tooltipLatLng = foundLatLng;
                tooltip.textContent = text;
                tooltip.style.transition = 'none';
                tooltip.style.display = 'block';
                this.positionTooltip();
            } else {
                this.hideTooltip();
            }
        } else {
            this.hideTooltip();
        }
    });

    mapContainer.addEventListener('mouseleave', () => this.hideTooltip());
    window.addEventListener('resize', () => this.positionTooltip());
        
        this.circleCanvas = document.createElement('canvas');
    }

    hideTooltip() {
        this._tooltipLatLng = null;
        const tooltip = document.getElementById('friend-tooltip');
        if (tooltip) tooltip.style.display = 'none';
    }

    positionTooltip(zoomAnim = null) {
        const tooltip = document.getElementById('friend-tooltip');
        if (!tooltip || !this._tooltipLatLng || !this.map) return;
        if (tooltip.style.display === 'none') return;
        const rect = document.getElementById('map').getBoundingClientRect();
        let point = this.map.latLngToContainerPoint(this._tooltipLatLng);
        if (zoomAnim) {
            point = {
                x: zoomAnim.center.x + (point.x - zoomAnim.center.x) * zoomAnim.scale,
                y: zoomAnim.center.y + (point.y - zoomAnim.center.y) * zoomAnim.scale,
            };
            tooltip.style.transition = zoomAnim.animate
                ? 'left 0.25s cubic-bezier(0, 0, 0.25, 1), top 0.25s cubic-bezier(0, 0, 0.25, 1)'
                : 'none';
        }
        if (point.x < -40 || point.y < -40 || point.x > rect.width + 40 || point.y > rect.height + 40) {
            this.hideTooltip();
            return;
        }
        const left = Math.min(rect.left + point.x + 12, window.innerWidth - tooltip.offsetWidth - 8);
        const top = Math.max(8, Math.min(rect.top + point.y - 10, window.innerHeight - tooltip.offsetHeight - 8));
        tooltip.style.left = `${Math.max(8, left)}px`;
        tooltip.style.top = `${top}px`;
    }

    // Zoom-0 world-pixel projection, cached on the location object.
    // Screen position at any zoom is then just _px0 * 2^zoom + offset,
    // so redraws/tooltip scans over tens of thousands of circles do no
    // per-point Mercator math.
    projected0(location) {
        if (location._px0 === undefined) {
            const p = this.map.project(location.latlng || location, 0);
            location._px0 = p.x;
            location._py0 = p.y;
        }
        return location;
    }

    updateMask(padFraction = this._maskPadFraction || 0.75) {
        if (!this.maskCanvas || !this.map) return;
        const mapContainer = document.getElementById('map');
        const rect = mapContainer.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        // Oversize the fog canvas (75% on each side normally, more for a
        // multi-level zoom-out). When Leaflet zooms out, the canvas scales
        // down with the tiles; the padding keeps fog covering the whole
        // viewport instead of exposing a shrinking edge.
        this._maskPadFraction = padFraction;
        const padX = Math.ceil(rect.width * padFraction);
        const padY = Math.ceil(rect.height * padFraction);
        const width = Math.ceil(rect.width) + padX * 2;
        const height = Math.ceil(rect.height) + padY * 2;
        this._maskPadX = padX;
        this._maskPadY = padY;
        if (this.maskCanvas.width !== width || this.maskCanvas.height !== height) {
            this.maskCanvas.width = width;
            this.maskCanvas.height = height;
        }
        if (this.circleCanvas.width !== width || this.circleCanvas.height !== height) {
            this.circleCanvas.width = width;
            this.circleCanvas.height = height;
        }
        this.maskCanvas.style.width = `${width}px`;
        this.maskCanvas.style.height = `${height}px`;
        // Anchor the canvas in layer coordinates: its top-left is a fixed
        // map location, so Leaflet moves it with the tiles on pan/pinch.
        this._maskOriginLatLng = this.map.containerPointToLatLng(L.point(-padX, -padY));
        this._maskZoom = this.map.getZoom();
        const origin = this.map.latLngToLayerPoint(this._maskOriginLatLng);
        this._maskOriginLayerPoint = origin;
        this.maskCanvas.style.transition = 'none';
        L.DomUtil.setTransform(this.maskCanvas, origin, 1);

        const ctx = this.maskCanvas.getContext('2d');
        const circleCtx = this.circleCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = 'rgba(13, 38, 26, 0.43)';
        ctx.fillRect(0, 0, width, height);

        // 500 m in screen pixels is effectively constant across the padded
        // viewport, so calculate it once.
        const radiusM = 500;
        const center = this.map.getCenter();
        const centerPoint = this.map.latLngToLayerPoint(center);
        const radiusPoint = this.map.latLngToLayerPoint(
            L.latLng(center.lat + radiusM / 111320, center.lng));
        const pixelRadius = Math.max(1, Math.abs(radiusPoint.y - centerPoint.y));

        // Everyone's circles, fast: cull to the padded viewport, then
        // decimate on a grid. A circle whose centre lands in a cell that
        // already has a drawn circle adds (almost) nothing to the union —
        // cell is 0.7x the radius, so the skipped centre is at most ~1
        // radius from a drawn one — but at city zoom thousands of GPS
        // points collapse to the few hundred cells they actually cover.
        // The cell floor caps the drawn count however many points exist.
        // Heatmap keeps a finer grid since overlap is its signal.
        let cell = Math.min(32, Math.max(2, pixelRadius * 0.7));
        if (this.heatmapEnabled) cell = Math.max(1.5, cell * 0.45);
        cell = Math.max(cell, Math.sqrt((width * height) / 16000));
        // When the cap forces cells wider than the circles (far zoom-out),
        // draw slightly larger dots so covered ground still reads as one
        // blob instead of sparse polka dots. Capped at 1.6x true radius.
        const drawRadius = Math.max(pixelRadius,
            Math.min(cell * 0.62, pixelRadius * 1.6));
        const scale = Math.pow(2, this.map.getZoom());
        const pixelOrigin = this.map.getPixelOrigin();
        const baseX = -pixelOrigin.x - origin.x;
        const baseY = -pixelOrigin.y - origin.y;
        const stats = { considered: 0, drawn: 0, cell: +cell.toFixed(1),
            pixelRadius: +pixelRadius.toFixed(1) };
        this._maskStats = stats;

        // One decimated pass per person, reused for the fog cut-out and
        // the colour tint (previously every point was projected and
        // arc()-ed twice). Returns flat [x, y, ...] + clamped bbox.
        const visiblePoints = (locations, include = null) => {
            const pts = [];
            const seen = new Set();
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const location of locations) {
                if (include && !include(location)) continue;
                stats.considered++;
                if (this._dateFilter) {
                    if (location._tsMs === undefined) {
                        location._tsMs = location.ts ? Date.parse(location.ts) : NaN;
                    }
                    if (!(location._tsMs >= this._dateFilter.from &&
                          location._tsMs <= this._dateFilter.to)) continue;
                }
                this.projected0(location);
                const x = location._px0 * scale + baseX;
                if (x < -drawRadius || x > width + drawRadius) continue;
                const y = location._py0 * scale + baseY;
                if (y < -drawRadius || y > height + drawRadius) continue;
                const key = Math.floor(x / cell) * 100000 + Math.floor(y / cell);
                if (seen.has(key)) continue;
                seen.add(key);
                pts.push(x, y);
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
            stats.drawn += pts.length / 2;
            if (!pts.length) return { pts, bbox: null };
            const bx = Math.max(0, Math.floor(minX - drawRadius));
            const by = Math.max(0, Math.floor(minY - drawRadius));
            return { pts, bbox: {
                x: bx, y: by,
                w: Math.min(width, Math.ceil(maxX + drawRadius)) - bx,
                h: Math.min(height, Math.ceil(maxY + drawRadius)) - by,
            } };
        };
        const drawPoints = (targetCtx, pts, radius = drawRadius) => {
            targetCtx.beginPath();
            for (let i = 0; i < pts.length; i += 2) {
                targetCtx.moveTo(pts[i] + radius, pts[i + 1]);
                targetCtx.arc(pts[i], pts[i + 1], radius, 0, Math.PI * 2);
            }
            targetCtx.fill();
        };
        // Heatmap: fill each circle separately so overlaps accumulate
        // alpha (one batched path fills the union once — the old
        // heatmap looked identical to the flat tint).
        const drawHeatPoints = (targetCtx, pts) => {
            for (let i = 0; i < pts.length; i += 2) {
                targetCtx.beginPath();
                targetCtx.arc(pts[i], pts[i + 1], drawRadius, 0, Math.PI * 2);
                targetCtx.fill();
            }
        };

        const people = [];
        for (const friendId in this.friendsLocations) {
            if (!getIncomingSharingSetting(friendId, 'circles')) continue;
            const friend = this.friendsLocations[friendId];
            people.push({ color: friend.color, ...visiblePoints(friend.locations) });
        }
        // Own points inside a privacy bubble stay, drawn dimmer:
        // they are hidden from friends who can't see that bubble,
        // not deleted. New points inside are never recorded.
        const mine = { color: this.color,
            ...visiblePoints(this.visitedLocations, loc => !this.pointInBubble(loc)) };
        const mineDim = { color: this.color, alpha: 0.1,
            ...visiblePoints(this.visitedLocations, loc => this.pointInBubble(loc)) };

        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0, 0, 0, 1)';
        drawPoints(ctx, mineDim.pts);
        drawPoints(ctx, mine.pts);
        for (const person of people) drawPoints(ctx, person.pts);

        if (this.userId) {
            const hexToRgb = (hex) => {
                const h = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#ffffff';
                return {
                    r: parseInt(h.slice(1, 3), 16),
                    g: parseInt(h.slice(3, 5), 16),
                    b: parseInt(h.slice(5, 7), 16),
                };
            };
            const everyone = [...people, mineDim, mine].filter(p => p.bbox);
            if (everyone.length) {
                // Tint only where circles are: clear/copy just the union
                // bbox instead of three full-canvas passes per person.
                const ux = Math.min(...everyone.map(p => p.bbox.x));
                const uy = Math.min(...everyone.map(p => p.bbox.y));
                const uw = Math.max(...everyone.map(p => p.bbox.x + p.bbox.w)) - ux;
                const uh = Math.max(...everyone.map(p => p.bbox.y + p.bbox.h)) - uy;
                circleCtx.setTransform(1, 0, 0, 1, 0, 0);
                circleCtx.globalCompositeOperation = 'source-over';
                circleCtx.clearRect(ux, uy, uw, uh);

                // Dark colours (black): light halo ring around the
                // union first, so the path reads against the fog.
                if (!this._flatCanvas) this._flatCanvas = document.createElement('canvas');
                const haloTmp = this._flatCanvas;
                if (haloTmp.width !== width || haloTmp.height !== height) {
                    haloTmp.width = width;
                    haloTmp.height = height;
                }
                for (const person of everyone) {
                    if (!isDarkColor(person.color)) continue;
                    const { x, y, w, h } = person.bbox;
                    const hc = haloTmp.getContext('2d');
                    hc.setTransform(1, 0, 0, 1, 0, 0);
                    hc.globalCompositeOperation = 'source-over';
                    hc.clearRect(x, y, w, h);
                    hc.fillStyle = 'rgba(0,0,0,1)';
                    drawPoints(hc, person.pts,
                        drawRadius + Math.max(2, drawRadius * 0.09));
                    hc.globalCompositeOperation = 'source-in';
                    hc.fillStyle = 'rgba(255, 255, 255, 0.8)';
                    hc.fillRect(x, y, w, h);
                    circleCtx.drawImage(haloTmp, x, y, w, h, x, y, w, h);
                }

                if (this.heatmapEnabled) {
                    for (const person of everyone) {
                        const rgb = hexToRgb(person.color);
                        const dark = isDarkColor(person.color);
                        const alpha = person.alpha !== undefined ? person.alpha
                            : dark ? 0.42 : 0.2;
                        circleCtx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
                        drawHeatPoints(circleCtx, person.pts);
                    }
                } else {
                    if (!this._flatCanvas) this._flatCanvas = document.createElement('canvas');
                    const tmp = this._flatCanvas;
                    if (tmp.width !== width || tmp.height !== height) {
                        tmp.width = width;
                        tmp.height = height;
                    }
                    const tc = tmp.getContext('2d');
                    for (const person of everyone) {
                        const { x, y, w, h } = person.bbox;
                        const rgb = hexToRgb(person.color);
                        tc.setTransform(1, 0, 0, 1, 0, 0);
                        tc.globalCompositeOperation = 'source-over';
                        tc.clearRect(x, y, w, h);
                        tc.fillStyle = 'rgba(0,0,0,1)';
                        drawPoints(tc, person.pts);
                        tc.globalCompositeOperation = 'source-in';
                        tc.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${person.alpha !== undefined ? person.alpha : isDarkColor(person.color) ? 0.72 : 0.3})`;
                        tc.fillRect(x, y, w, h);
                        circleCtx.drawImage(tmp, x, y, w, h, x, y, w, h);
                    }
                }

                ctx.globalCompositeOperation = 'source-over';
                ctx.drawImage(this.circleCanvas, ux, uy, uw, uh, ux, uy, uw, uh);
            }
            // Dot skin effect over my own (already culled + decimated)
            // circles only; batched + capped in drawSkinCircles so the
            // fog redraw stays in its perf budget. Heatmap keeps its
            // overlap signal unskinned; the pointer stays skinned.
            if (!this.heatmapEnabled && mine.pts.length) {
                drawSkinCircles(ctx, mine.pts, drawRadius, hexToRgb(this.color));
            }
        }
    }

    // ---- privacy bubbles ----------------------------------------------
    // Placeable circles where Mapper won't record new points. Points
    // already inside stay (drawn dimmer for the owner) and are
    // hidden from friends who are not members of that bubble
    // (privacy_bubble_members; members can see them). Synced to
    // privacy_bubbles with localStorage as the cache enforcement
    // reads, so foreground/background checks work offline.
    bubbleStorageKey() {
        return `mapper-privacy-bubbles:${this.userId}`;
    }

    loadPrivacyBubbles() {
        if (this._bubblesLoadedFor === this.userId) return this.privacyBubbles;
        this._bubblesLoadedFor = this.userId;
        this.privacyBubbles = [];
        if (!this.userId) return this.privacyBubbles;
        try {
            const raw = JSON.parse(localStorage.getItem(this.bubbleStorageKey()) || '[]');
            if (Array.isArray(raw)) {
                this.privacyBubbles = raw.filter(b => b &&
                    Number.isFinite(b.lat) && Number.isFinite(b.lng) &&
                    Number.isFinite(b.radius) && b.radius > 0)
                    .map(b => ({
                        id: String(b.id || Math.random().toString(36).slice(2)),
                        name: typeof b.name === 'string' ? b.name.slice(0, 40) : '',
                        lat: b.lat, lng: b.lng,
                        radius: Math.min(5000, Math.max(100, b.radius)),
                        members: Array.isArray(b.members)
                            ? [...new Set(b.members.filter(m => typeof m === 'string'))]
                            : [],
                    }));
            }
        } catch (e) { /* storage unavailable: no bubbles */ }
        return this.privacyBubbles;
    }

    savePrivacyBubbles() {
        if (!this.userId) return;
        try {
            localStorage.setItem(this.bubbleStorageKey(), JSON.stringify(this.privacyBubbles));
        } catch (e) { /* storage unavailable */ }
    }

    showPrivacyBubbles() {
        try { return localStorage.getItem('mapper-show-bubbles') !== 'off'; }
        catch (e) { return true; }
    }

    static distanceMeters(lat1, lng1, lat2, lng2) {
        const rad = Math.PI / 180;
        const dLat = (lat2 - lat1) * rad;
        const dLng = (lng2 - lng1) * rad;
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
        return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    isInPrivacyBubble(lat, lng, bubbles = null) {
        if (!this.userId) return false;
        const list = bubbles || this.loadPrivacyBubbles();
        return list.some(b =>
            MapTracker.distanceMeters(lat, lng, b.lat, b.lng) <= b.radius);
    }

    // Cached per location object for the mask redraw: the flag is
    // only recomputed when the bubble set/geometry changes.
    pointInBubble(location) {
        const bubbles = this.loadPrivacyBubbles();
        if (!bubbles.length) return false;
        const version = bubbles.map(b =>
            `${b.id}:${b.lat},${b.lng},${b.radius}`).join(';');
        if (location._bubbleVersion !== version) {
            const ll = location.latlng || location;
            location._inBubble = this.isInPrivacyBubble(ll.lat, ll.lng, bubbles);
            location._bubbleVersion = version;
        }
        return !!location._inBubble;
    }

    formatRadius(radius) {
        return radius < 1000 ? `${Math.round(radius)} m`
            : `${(radius / 1000).toFixed(radius % 1000 === 0 ? 0 : 1)} km`;
    }

    renderPrivacyBubbles() {
        if (!this.map || !this.bubbleLayer) return;
        this.bubbleLayer.clearLayers();
        if (!this.userId) return;
        if (!this.showPrivacyBubbles() && !this.editingBubble) return;
        for (const bubble of this.privacyBubbles) {
            if (this.editingBubble && this.editingBubble.id === bubble.id) continue;
            const circle = L.circle([bubble.lat, bubble.lng], {
                radius: bubble.radius,
                color: '#bc3229', weight: 2, dashArray: '6 6',
                fillColor: '#bc3229', fillOpacity: 0.1,
                interactive: false,
            }).addTo(this.bubbleLayer);
            if (bubble.name) {
                circle.bindTooltip(bubble.name, {
                    permanent: true, direction: 'center', offset: [0, -22],
                    className: 'privacy-bubble-label',
                });
            }
        }
        if (this.editingBubble) this.updateBubbleDraft();
    }

    startBubbleEdit(bubble = null) {
        if (!this.userId || !this.map) return;
        const center = bubble
            ? { lat: bubble.lat, lng: bubble.lng }
            : (this.currentMarker
                ? this.currentMarker.getLatLng()
                : this.map.getCenter());
        // New bubbles start at the current location (or map centre);
        // drag the centre dot to adjust — no tap-to-place needed.
        this.editingBubble = {
            id: bubble ? bubble.id : null,
            name: bubble ? bubble.name : '',
            lat: center.lat, lng: center.lng,
            radius: bubble ? bubble.radius : 500,
            members: bubble && Array.isArray(bubble.members) ? [...bubble.members] : [],
        };
        document.getElementById('profile-modal').style.display = 'none';
        document.getElementById('bubble-editor-title').textContent =
            bubble ? 'Edit privacy bubble' : 'Privacy bubble';
        document.getElementById('bubble-name').value = this.editingBubble.name;
        const slider = document.getElementById('bubble-radius');
        slider.value = this.editingBubble.radius;
        document.getElementById('bubble-radius-value').textContent =
            this.formatRadius(this.editingBubble.radius);
        document.getElementById('bubble-editor').classList.remove('hidden');
        panMapTo(this.map, [center.lat, center.lng], false);
        this.renderPrivacyBubbles();
        this.renderBubbleMembers();
    }

    // Friend picker in the bubble editor: checked friends are
    // members who can see points inside this bubble.
    async renderBubbleMembers() {
        const list = document.getElementById('bubble-members');
        if (!list || !this.editingBubble) return;
        const draft = this.editingBubble;
        list.dataset.ready = '';
        list.innerHTML = '';
        const friendships = await loadFriends(this.userId);
        if (this.editingBubble !== draft) return; // editor moved on
        const friends = friendships.map(f => {
            const mine = f.user_id_1 === this.userId;
            const info = (mine ? f.friend2 : f.friend1) || {};
            return { id: mine ? f.user_id_2 : f.user_id_1,
                username: info.username || 'Friend' };
        });
        if (!friends.length) {
            const empty = document.createElement('p');
            empty.className = 'bubble-members-empty';
            empty.textContent = 'No friends yet';
            list.appendChild(empty);
        }
        for (const friend of friends) {
            const row = document.createElement('label');
            row.className = 'bubble-member';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.value = friend.id;
            input.checked = draft.members.includes(friend.id);
            const name = document.createElement('span');
            name.textContent = friend.username;
            row.append(input, name);
            list.appendChild(row);
        }
        list.dataset.ready = '1';
    }

    updateBubbleDraft() {
        if (!this.map || !this.bubbleLayer || !this.editingBubble) return;
        const draft = this.editingBubble;
        if (this._draftCircle) this.bubbleLayer.removeLayer(this._draftCircle);
        if (this._draftMarker) this.bubbleLayer.removeLayer(this._draftMarker);
        this._draftCircle = L.circle([draft.lat, draft.lng], {
            radius: draft.radius,
            color: '#bc3229', weight: 2.5, dashArray: '6 6',
            fillColor: '#bc3229', fillOpacity: 0.16,
            interactive: false,
        }).addTo(this.bubbleLayer);
        this._draftMarker = L.marker([draft.lat, draft.lng], {
            draggable: true,
            icon: L.divIcon({
                className: 'bubble-center-icon',
                html: '<div class="bubble-center-dot"></div>',
                iconSize: [22, 22], iconAnchor: [11, 11],
            }),
        }).addTo(this.bubbleLayer);
        this._draftMarker.on('drag', (e) => {
            const ll = e.target.getLatLng();
            this.editingBubble.lat = ll.lat;
            this.editingBubble.lng = ll.lng;
            if (this._draftCircle) this._draftCircle.setLatLng(ll);
        });
        const valueEl = document.getElementById('bubble-radius-value');
        if (valueEl) valueEl.textContent = this.formatRadius(draft.radius);
    }

    cancelBubbleEdit() {
        this.editingBubble = null;
        this._draftCircle = null;
        this._draftMarker = null;
        const editor = document.getElementById('bubble-editor');
        if (editor) editor.classList.add('hidden');
        this.renderPrivacyBubbles();
    }

    async saveBubbleEdit() {
        if (!this.userId || !this.editingBubble) return;
        const draft = { ...this.editingBubble };
        draft.name = document.getElementById('bubble-name').value.trim().slice(0, 40);
        draft.radius = Math.min(5000, Math.max(100,
            Number(document.getElementById('bubble-radius').value) || draft.radius));
        const memberList = document.getElementById('bubble-members');
        if (memberList && memberList.dataset.ready === '1') {
            draft.members = [...memberList.querySelectorAll('input:checked')]
                .map(input => input.value);
        }
        // Existing points inside stay — never removed. They render
        // dimmer for the owner and are hidden from friends who are
        // not members; only new recording inside is blocked.
        this.loadPrivacyBubbles();
        if (draft.id) {
            this.privacyBubbles = this.privacyBubbles.map(b => b.id === draft.id ? draft : b);
        } else {
            draft.id = (crypto.randomUUID ? crypto.randomUUID()
                : Math.random().toString(36).slice(2));
            this.privacyBubbles.push(draft);
        }
        this.savePrivacyBubbles();
        enqueueSync({ type: 'bubble-upsert', bubble: { ...draft } });
        if (this._lastTrackedLocation &&
            this.isInPrivacyBubble(this._lastTrackedLocation.lat, this._lastTrackedLocation.lng)) {
            this._lastTrackedLocation = null;
        }
        this.cancelBubbleEdit();
        this.renderPrivacyBubbleList();
        this.updateMask(); // dim points now inside the bubble
        if (window.openMapperProfile) window.openMapperProfile();
    }

    deletePrivacyBubble(id) {
        const bubble = this.loadPrivacyBubbles().find(b => b.id === id);
        if (!bubble) return;
        if (!confirm(`Delete privacy bubble${bubble.name ? ` “${bubble.name}”` : ''}?`)) return;
        this.privacyBubbles = this.privacyBubbles.filter(b => b.id !== id);
        this.savePrivacyBubbles();
        enqueueSync({ type: 'bubble-delete', bubbleId: id });
        this.renderPrivacyBubbles();
        this.renderPrivacyBubbleList();
        this.updateMask();
    }

    renderPrivacyBubbleList() {
        const list = document.getElementById('privacy-bubble-list');
        const empty = document.getElementById('privacy-bubble-empty');
        if (!list) return;
        const bubbles = this.userId ? this.loadPrivacyBubbles() : [];
        list.innerHTML = '';
        bubbles.forEach((bubble, i) => {
            const item = document.createElement('div');
            item.className = 'privacy-bubble-item';
            const info = document.createElement('div');
            info.className = 'privacy-bubble-info';
            const name = document.createElement('div');
            name.className = 'privacy-bubble-name';
            name.textContent = bubble.name || `Bubble ${i + 1}`;
            const radius = document.createElement('div');
            radius.className = 'privacy-bubble-radius';
            const memberCount = Array.isArray(bubble.members) ? bubble.members.length : 0;
            radius.textContent = this.formatRadius(bubble.radius)
                + (memberCount ? ` · ${memberCount} can see` : '');
            info.append(name, radius);
            const actions = document.createElement('div');
            actions.className = 'privacy-bubble-actions';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'privacy-bubble-edit';
            edit.textContent = 'Edit';
            edit.addEventListener('click', () => this.startBubbleEdit(bubble));
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'privacy-bubble-delete';
            del.textContent = 'Delete';
            del.addEventListener('click', () => this.deletePrivacyBubble(bubble.id));
            actions.append(edit, del);
            item.append(info, actions);
            list.appendChild(item);
        });
        if (empty) empty.style.display = bubbles.length ? 'none' : '';
        const slider = document.getElementById('show-bubbles-slider');
        const status = document.getElementById('show-bubbles-status');
        if (slider) slider.checked = this.showPrivacyBubbles();
        if (status) status.textContent = this.showPrivacyBubbles() ? 'ON' : 'OFF';
    }

    async loadLocationsFromDB() {
        if (!this.userId) {
            return;
        }
        const loadStartedAt = new Date().toISOString();
        
        // paginate for 1000+ rows
        const pageSize = 1000;
        let page = 0;
        let allData = [];

        while (true) {
            const from = page * pageSize;
            const to = from + pageSize - 1;
            const { data, error } = await sb.from('visited_locations').select('lat, lng, created_at').eq('user_id', this.userId).range(from, to);

            if (error) {
                console.error('loadLocationsFromDB error:', error);
                break;
            }

            if (!data || data.length === 0) break;

            allData = allData.concat(data);

            if (data.length < pageSize) break;
            page++;
        }

        // assign a fresh array so overlapping loads can't duplicate locations
        // (keep spots tracked live while the query was running).
        // Points inside a privacy bubble stay; they render dimmer.
        const liveSpots = this.visitedLocations.filter(l => l.ts >= loadStartedAt);
        this.visitedLocations = allData
            .map(row => ({ latlng: L.latLng(row.lat, row.lng), ts: row.created_at }))
            .concat(liveSpots);
        // Points recorded while the app was closed/backgrounded may still
        // be in the upload queue: show their circles now, upload or not.
        this.mergeQueuedIntoVisited();
        this.updateMask();
        this.flushLocationQueue();
    }

    async loadFriendsLocations() {
        if (!this.userId) return;
        
        // list friends
        let { data: friendsData, error: friendsError } = await sb.from('friends').select('id, user_id_1, user_id_2, friend1:user_id_1(username, color, avatar_url, dot_skin), friend2:user_id_2(username, color, avatar_url, dot_skin)').or(`user_id_1.eq.${this.userId},user_id_2.eq.${this.userId}`);
        if (friendsError && isMissingTableError(friendsError)) {
            // schema-v2 run before dot_skin existed: friends still load
            ({ data: friendsData, error: friendsError } = await sb.from('friends').select('id, user_id_1, user_id_2, friend1:user_id_1(username, color, avatar_url), friend2:user_id_2(username, color, avatar_url)').or(`user_id_1.eq.${this.userId},user_id_2.eq.${this.userId}`));
        }
        
        if (friendsError) {
            console.error('Error loading friends:', friendsError);
            return;
        }

        if (!friendsData || friendsData.length === 0) {
            this.friendsLocations = {};
            this.renderFriendIcons();
            this.updateMask();
            return;
        }
        
        // load friend locations (all friends in parallel)
        const loaded = {};
        await Promise.all(friendsData.map(async (friendship) => {
            const friendId = friendship.user_id_1 === this.userId ? friendship.user_id_2 : friendship.user_id_1;
            const friendInfo = friendship.user_id_1 === this.userId ? friendship.friend2 : friendship.friend1;
            // honour what this friend shares with me: if both circles
            // and current location are off, don't fetch their points
            // at all (rendering enforces each one separately too)
            if (!getIncomingSharingSetting(friendId, 'circles')
                && !getIncomingSharingSetting(friendId, 'currentLocation')) return;

            const pageSize = 1000;
            let page = 0;
            let allLocations = [];

            while (true) {
                const from = page * pageSize;
                const to = from + pageSize - 1;
                const { data: locations, error: locError } = await sb.from('visited_locations').select('lat, lng, created_at').eq('user_id', friendId).range(from, to);

                if (locError) {
                    console.error('Error loading locations for friend', friendId, ':', locError);
                    break;
                }

                if (!locations || locations.length === 0) break;
                allLocations = allLocations.concat(locations);
                if (locations.length < pageSize) break;
                page++;
            }

            // Hide points inside this friend's privacy bubbles unless
            // I'm a member of the bubble. schema-v3-privacy.sql lets
            // friends read bubble geometry and also filters these
            // points out server-side; this client pass covers data
            // fetched before that patch is applied.
            let visibleLocations = allLocations;
            try {
                const { data: friendBubbles, error: bubbleError } = await sb
                    .from('privacy_bubbles').select('id, lat, lng, radius_m')
                    .eq('user_id', friendId);
                if (!bubbleError && Array.isArray(friendBubbles) && friendBubbles.length) {
                    let allowed = new Set();
                    const { data: memberRows, error: memberError } = await sb
                        .from('privacy_bubble_members').select('bubble_id, friend_id')
                        .in('bubble_id', friendBubbles.map(b => b.id));
                    if (!memberError && Array.isArray(memberRows)) {
                        allowed = new Set(memberRows
                            .filter(m => m.friend_id === this.userId)
                            .map(m => m.bubble_id));
                    }
                    const hidden = friendBubbles.filter(b => !allowed.has(b.id));
                    if (hidden.length) {
                        visibleLocations = allLocations.filter(row => !hidden.some(b =>
                            MapTracker.distanceMeters(row.lat, row.lng, b.lat, b.lng)
                                <= b.radius_m));
                    }
                }
            } catch (e) { /* bubbles unreadable: show as before */ }

            if (visibleLocations.length > 0) {
                loaded[friendId] = {
                    color: friendInfo?.color || '#ffffff',
                    username: friendInfo?.username || 'Friend',
                    avatar_url: friendInfo?.avatar_url || null,
                    dot_skin: friendInfo?.dot_skin || null,
                    locations: visibleLocations.map(row => ({ latlng: L.latLng(row.lat, row.lng), ts: row.created_at }))
                };
            }
        }));

        // toggled off (or signed out) while loading: don't show them
        const slider = document.getElementById('show-friends-slider');
        if ((slider && !slider.checked) || !this.userId) return;
        this.friendsLocations = loaded;
        this.renderFriendIcons();
        this.updateMask();
    }

    clearFriendsLocations() {
        this.friendsLocations = {};
        this.renderFriendIcons();
        closeDotCard();
        this.updateMask();
    }

    // ---- friend current-location icons --------------------------------
    // Each friend's profile picture (or initial) at their latest visited
    // location, while Show friends is on.
    renderFriendIcons() {
        if (!this.map || !this.friendIconLayer) return;
        this.friendIconLayer.clearLayers();
        const slider = document.getElementById('show-friends-slider');
        if (!this.userId || (slider && !slider.checked)) return;
        for (const friendId in this.friendsLocations) {
            if (!getIncomingSharingSetting(friendId, 'currentLocation')) continue;
            const friend = this.friendsLocations[friendId];
            if (!friend.locations.length) continue;
            let latest = friend.locations[0];
            for (const loc of friend.locations) {
                if ((Date.parse(loc.ts) || 0) >= (Date.parse(latest.ts) || 0)) latest = loc;
            }
            const ll = latest.latlng || latest;
            const color = /^#[0-9a-f]{6}$/i.test(friend.color || '') ? friend.color : '#1d6a43';
            let inner;
            if (friend.avatar_url) {
                inner = `<img src="${String(friend.avatar_url).replace(/"/g, '%22')}" alt="" draggable="false" />`;
            } else {
                inner = `<span>${escapeHtml((friend.username || '?').trim().charAt(0).toUpperCase() || '?')}</span>`;
            }
            const skin = validSkin(friend.dot_skin);
            const marker = L.marker([ll.lat, ll.lng], {
                icon: L.divIcon({
                    className: 'friend-location-icon',
                    html: `<div class="friend-location-pointer skin-${skin}${isDarkColor(color) ? ' is-dark' : ''}" style="--pointer-color:${color};color:${getContrastColor(color)}"><span class="location-pointer-pulse"></span><span class="location-pointer-face" style="background:${color}">${inner}</span></div>`,
                    iconSize: [38, 38], iconAnchor: [19, 19],
                }),
                keyboard: false,
                title: friend.username || 'Friend',
                zIndexOffset: 500,
            }).addTo(this.friendIconLayer);
            marker.on('click', () => openDotCard({
                friendId, username: friend.username, color: friend.color,
                avatar_url: friend.avatar_url, lat: ll.lat, lng: ll.lng, ts: latest.ts,
            }));
        }
    }

    // Nearest friend circle centre to a container point, for tap-to-react.
    findFriendDotAt(point) {
        if (!this.map || !point) return null;
        const center = this.map.getCenter();
        const pixelRadius = Math.abs(
            this.map.latLngToContainerPoint(L.latLng(center.lat + 500 / 111320, center.lng)).y -
            this.map.latLngToContainerPoint(center).y);
        const threshold = Math.max(24, Math.min(pixelRadius, 90));
        const scale = Math.pow(2, this.map.getZoom());
        const ref = this.map.project(this.map.containerPointToLatLng(L.point(0, 0)), 0);
        const baseX = -ref.x * scale, baseY = -ref.y * scale;
        let best = null, bestDist = threshold;
        for (const friendId in this.friendsLocations) {
            if (!getIncomingSharingSetting(friendId, 'circles')) continue;
            const friend = this.friendsLocations[friendId];
            for (const loc of friend.locations) {
                this.projected0(loc);
                const dx = loc._px0 * scale + baseX - point.x;
                if (dx > bestDist || dx < -bestDist) continue;
                const dy = loc._py0 * scale + baseY - point.y;
                if (dy > bestDist || dy < -bestDist) continue;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist <= bestDist) {
                    const ll = loc.latlng || loc;
                    bestDist = dist;
                    best = { friendId, username: friend.username, color: friend.color,
                        avatar_url: friend.avatar_url, lat: ll.lat, lng: ll.lng, ts: loc.ts };
                }
            }
        }
        return best;
    }

    // Nearest own circle centre to a container point, for tap-to-note.
    findOwnDotAt(point) {
        if (!this.map || !point || !this.visitedLocations.length) return null;
        const center = this.map.getCenter();
        const pixelRadius = Math.abs(
            this.map.latLngToContainerPoint(L.latLng(center.lat + 500 / 111320, center.lng)).y -
            this.map.latLngToContainerPoint(center).y);
        const threshold = Math.max(24, Math.min(pixelRadius, 90));
        const scale = Math.pow(2, this.map.getZoom());
        const ref = this.map.project(this.map.containerPointToLatLng(L.point(0, 0)), 0);
        const baseX = -ref.x * scale, baseY = -ref.y * scale;
        let best = null, bestDist = threshold;
        for (const loc of this.visitedLocations) {
            this.projected0(loc);
            const dx = loc._px0 * scale + baseX - point.x;
            if (dx > bestDist || dx < -bestDist) continue;
            const dy = loc._py0 * scale + baseY - point.y;
            if (dy > bestDist || dy < -bestDist) continue;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist <= bestDist) {
                const ll = loc.latlng || loc;
                bestDist = dist;
                best = { lat: ll.lat, lng: ll.lng, ts: loc.ts };
            }
        }
        return best;
    }

    // ---- favourite / want-to-go places --------------------------------
    // Synced to saved_places (kind favourite / want_to_go) with
    // localStorage as the on-device cache and offline fallback.
    placesStorageKey() { return `mapper-places:${this.userId}`; }

    loadPlaces() {
        const empty = { favourites: [], wantToGo: [] };
        if (!this.userId) return empty;
        try {
            const raw = JSON.parse(localStorage.getItem(this.placesStorageKey()) || 'null');
            if (!raw) return empty;
            const clean = (list) => (Array.isArray(list) ? list : [])
                .filter(pl => pl && Number.isFinite(pl.lat) && Number.isFinite(pl.lng))
                .map(pl => ({ id: String(pl.id || Math.random().toString(36).slice(2)),
                    name: typeof pl.name === 'string' && pl.name ? pl.name.slice(0, 120)
                        : formatCoords(pl.lat, pl.lng),
                    lat: pl.lat, lng: pl.lng }));
            return { favourites: clean(raw.favourites), wantToGo: clean(raw.wantToGo) };
        } catch (e) { return empty; }
    }

    savePlaces(places) {
        if (!this.userId) return;
        try { localStorage.setItem(this.placesStorageKey(), JSON.stringify(places)); }
        catch (e) { /* storage unavailable */ }
    }

    addPlace(kind, name, lat, lng) {
        if (!this.userId) return null;
        const places = this.loadPlaces();
        const existing = places[kind].find(pl =>
            MapTracker.distanceMeters(lat, lng, pl.lat, pl.lng) <= 25);
        if (existing) return existing;
        const place = { id: (crypto.randomUUID ? crypto.randomUUID()
                : Math.random().toString(36).slice(2)),
            name: (name || formatCoords(lat, lng)).slice(0, 120), lat, lng };
        places[kind].push(place);
        this.savePlaces(places);
        enqueueSync({ type: 'place-add',
            kind: kind === 'wantToGo' ? 'want_to_go' : 'favourite',
            place: { ...place } });
        this.renderPlaces();
        return place;
    }

    removePlace(kind, id) {
        const places = this.loadPlaces();
        if (!places[kind].some(pl => pl.id === id)) return;
        places[kind] = places[kind].filter(pl => pl.id !== id);
        this.savePlaces(places);
        enqueueSync({ type: 'place-delete', placeId: id });
        this.renderPlaces();
    }

    setPlaceMode(kind) {
        this.placeMode = kind;
        const banner = document.getElementById('place-mode-banner');
        const label = document.getElementById('place-mode-label');
        if (banner) banner.classList.toggle('hidden', !kind);
        if (label && kind) {
            label.textContent = kind === 'favourites'
                ? 'Tap map to add favourite' : 'Tap map to add want-to-go';
        }
    }

    renderPlaces() {
        this.renderPlacesList();
        if (!this.map || !this.placeLayer) return;
        this.placeLayer.clearLayers();
        if (!this.userId) return;
        const places = this.loadPlaces();
        const star = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3.6l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6-5.1-2.8-5.1 2.8 1.1-5.6L3.8 9.5l5.7-.7L12 3.6z"/></svg>';
        const pin = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';
        const addMarkers = (list, kind, cls, glyph) => {
            for (const place of list) {
                const marker = L.marker([place.lat, place.lng], {
                    icon: L.divIcon({
                        className: 'place-marker-icon',
                        html: `<div class="place-marker ${cls}">${glyph}</div>`,
                        iconSize: [34, 34], iconAnchor: [17, 17],
                    }),
                    keyboard: false, title: place.name,
                }).addTo(this.placeLayer);
                marker.bindTooltip(place.name, { direction: 'top', offset: [0, -18] });
                marker.on('click', () => openPlacesPanel());
            }
        };
        addMarkers(places.favourites, 'favourites', 'favourite', star);
        addMarkers(places.wantToGo, 'wantToGo', 'want-to-go', pin);
    }

    renderPlacesList() {
        const places = this.loadPlaces();
        const render = (list, kind, listId, emptyId, cls, glyph) => {
            const el = document.getElementById(listId);
            const empty = document.getElementById(emptyId);
            if (!el) return;
            el.innerHTML = '';
            for (const place of list) {
                const item = document.createElement('div');
                item.className = 'place-item';
                const icon = document.createElement('span');
                icon.className = `place-item-icon ${cls}`;
                icon.textContent = glyph;
                icon.setAttribute('aria-hidden', 'true');
                const name = document.createElement('button');
                name.type = 'button';
                name.className = 'place-item-name';
                name.textContent = place.name;
                name.addEventListener('click', () => {
                    closePlacesPanel();
                    panMapTo(this.map, [place.lat, place.lng]);
                });
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'place-remove';
                remove.textContent = 'Remove';
                remove.addEventListener('click', () => this.removePlace(kind, place.id));
                item.append(icon, name, remove);
                el.appendChild(item);
            }
            if (empty) empty.style.display = list.length ? 'none' : '';
        };
        render(places.favourites, 'favourites', 'favourites-list', 'favourites-empty', 'favourite', '★');
        render(places.wantToGo, 'wantToGo', 'want-to-go-list', 'want-to-go-empty', 'want-to-go', '⚑');
    }

    // Add a visited circle by hand (long-press). Same
    // visited_locations insert as GPS tracking; privacy bubbles still win.
    addManualVisited(lat, lng) {
        if (!this.userId) return false;
        if (this.isInPrivacyBubble(lat, lng)) return false;
        const ts = new Date().toISOString();
        this.visitedLocations.push({ latlng: L.latLng(lat, lng), ts });
        this.updateMask();
        this.saveLocationToDB(lat, lng, ts);
        return true;
    }

    // ---- dot reactions --------------------------------------------------
    // Local-only for now (localStorage per user). Every change is built as
    // an action object and dispatched as 'mapper:dot-reaction', so chat
    // sync later can send the same action instead of reworking the UI.
    reactionsStorageKey() { return `mapper-dot-reactions:${this.userId}`; }

    loadDotReactions() {
        if (!this.userId) return {};
        try {
            const raw = JSON.parse(localStorage.getItem(this.reactionsStorageKey()) || '{}');
            return raw && typeof raw === 'object' ? raw : {};
        } catch (e) { return {}; }
    }

    dotReactionKey(dot) {
        return `${dot.friendId}|${Number(dot.lat).toFixed(5)},${Number(dot.lng).toFixed(5)}|${dot.ts || ''}`;
    }

    getDotReaction(dot) {
        return this.loadDotReactions()[this.dotReactionKey(dot)] || { like: false, reaction: null };
    }

    toggleDotReaction(dot, reaction) {
        const all = this.loadDotReactions();
        const key = this.dotReactionKey(dot);
        const state = all[key] || { like: false, reaction: null };
        if (reaction === 'like') state.like = !state.like;
        else state.reaction = state.reaction === reaction ? null : reaction;
        if (!state.like && !state.reaction) delete all[key];
        else all[key] = state;
        if (this.userId) {
            try { localStorage.setItem(this.reactionsStorageKey(), JSON.stringify(all)); }
            catch (e) { /* storage unavailable */ }
        }
        const action = { type: 'dot-reaction', friendId: dot.friendId,
            username: dot.username || null, lat: dot.lat, lng: dot.lng, ts: dot.ts || null,
            reaction, active: reaction === 'like' ? state.like : state.reaction === reaction,
            state: { ...state } };
        window.dispatchEvent(new CustomEvent('mapper:dot-reaction', { detail: action }));
        return action;
    }

    // ---- location upload queue (write-ahead) --------------------------
    // Every recorded point is written to the localStorage queue FIRST,
    // synchronously, before any network attempt. Background inserts can
    // be suspended mid-flight or the app terminated before they settle;
    // queueing only on failure lost those points. Flush removes entries
    // only after Supabase confirms the insert.
    readLocationQueue() {
        try {
            const q = JSON.parse(localStorage.getItem('mapper-location-queue') || '[]');
            return Array.isArray(q) ? q : [];
        } catch (e) { return []; }
    }

    writeLocationQueue(q) {
        try { localStorage.setItem('mapper-location-queue', JSON.stringify(q.slice(-2000))); }
        catch (e) { /* storage unavailable */ }
        renderBgDiagnostics();
    }

    queueLocation(lat, lng, ts = null) {
        if (!this.userId || this.isInPrivacyBubble(lat, lng)) return false;
        const created_at = ts || new Date().toISOString();
        const q = this.readLocationQueue();
        const dupe = q.some(p => p.user_id === this.userId &&
            Math.abs(p.lat - lat) < 1e-9 && Math.abs(p.lng - lng) < 1e-9 &&
            p.created_at === created_at);
        if (!dupe) {
            q.push({ user_id: this.userId, lat, lng, created_at });
            this.writeLocationQueue(q);
        }
        return true;
    }

    // Kept name: queue the point, then try to upload the queue.
    async saveLocationToDB(lat, lng, ts = null) {
        if (!this.queueLocation(lat, lng, ts)) return;
        this.flushLocationQueue();
    }

    // Show queued (not yet uploaded) points as circles right away.
    mergeQueuedIntoVisited() {
        if (!this.userId) return 0;
        const keyOf = (lat, lng, ts) =>
            `${Number(lat).toFixed(5)},${Number(lng).toFixed(5)},${Math.floor((Date.parse(ts) || 0) / 1000)}`;
        const seen = new Set(this.visitedLocations.map(l => {
            const ll = l.latlng || l;
            return keyOf(ll.lat, ll.lng, l.ts);
        }));
        let added = 0;
        for (const p of this.readLocationQueue()) {
            if (p.user_id !== this.userId) continue;
            const ts = p.created_at || new Date().toISOString();
            const key = keyOf(p.lat, p.lng, ts);
            if (seen.has(key)) continue;
            seen.add(key);
            this.visitedLocations.push({ latlng: L.latLng(p.lat, p.lng), ts });
            added++;
        }
        if (added && !document.hidden) this.updateMask();
        else if (added) this._maskDirty = true;
        return added;
    }

    async flushLocationQueue() {
        if (!this.userId) return;
        if (this._flushInFlight) { this._flushAgain = true; return this._flushInFlight; }
        const run = (async () => {
            do {
                this._flushAgain = false;
                await this.flushLocationQueueOnce();
            } while (this._flushAgain && this.userId);
        })();
        this._flushInFlight = run;
        try { await run; } finally {
            if (this._flushInFlight === run) this._flushInFlight = null;
        }
    }

    async flushLocationQueueOnce() {
        if (!this.userId) return;
        const q = this.readLocationQueue();
        // Points recorded before a bubble covered them still upload;
        // recording inside a bubble is blocked when the point is made.
        const mine = q.filter(p => p.user_id === this.userId);
        if (!mine.length) { renderBgDiagnostics(); return; }
        try {
            // Refresh an expired access token first: timers are suspended
            // in the background, so the token is often stale by the time
            // a background point tries to upload.
            const { error: sessionError } = await sb.auth.getSession();
            if (sessionError) throw sessionError;
            let { error } = await sb.from('visited_locations').insert(mine);
            if (error && mine.some(p => p.created_at) &&
                (error.code === 'PGRST204' || error.code === '42703' ||
                 /created_at/.test(error.message || ''))) {
                // created_at may be server-owned in some setups: retry
                // without it rather than wedging the queue forever.
                const stripped = mine.map(({ user_id, lat, lng }) => ({ user_id, lat, lng }));
                ({ error } = await sb.from('visited_locations').insert(stripped));
            }
            if (error) throw error;
        } catch (e) {
            // Still offline / unauthorized: keep the queue, record why.
            this.recordBgDiagnostic({
                lastError: `${new Date().toISOString()} ${(e && e.message) || e || 'upload failed'}`,
            });
            renderBgDiagnostics();
            return;
        }
        // Remove exactly what was uploaded; points queued during the
        // insert stay for the next flush.
        const uploaded = new Set(mine);
        this.writeLocationQueue(this.readLocationQueue().filter(p => !uploaded.has(p) &&
            !mine.some(m => m.user_id === p.user_id && m.lat === p.lat &&
                m.lng === p.lng && m.created_at === p.created_at)));
        this.recordBgDiagnostic({ lastUploadAt: new Date().toISOString(), lastError: null });
        renderBgDiagnostics();
    }

    // ---- background diagnostics (Profile Settings, native app) --------
    recordBgDiagnostic(patch) {
        try {
            const raw = JSON.parse(localStorage.getItem('mapper-bg-diagnostics') || '{}');
            const next = { ...(raw && typeof raw === 'object' ? raw : {}),
                ...patch, userId: this.userId };
            localStorage.setItem('mapper-bg-diagnostics', JSON.stringify(next));
        } catch (e) { /* storage unavailable */ }
    }

    getBgDiagnostics() {
        let stored = {};
        try { stored = JSON.parse(localStorage.getItem('mapper-bg-diagnostics') || '{}') || {}; }
        catch (e) { /* storage unavailable */ }
        if (stored.userId && this.userId && stored.userId !== this.userId) stored = {};
        return {
            watcherOn: !!this.bgWatcherId,
            lastBgPointAt: stored.lastBgPointAt || null,
            lastUploadAt: stored.lastUploadAt || null,
            lastError: stored.lastError || null,
            queued: this.userId
                ? this.readLocationQueue().filter(p => p.user_id === this.userId).length
                : 0,
        };
    }

    // Background tracking (native iOS app only; web/PWA never see the
    // plugin and keep foreground-only behaviour).
    backgroundPlugin() {
        const cap = window.Capacitor;
        if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return null;
        return (cap.Plugins && cap.Plugins.BackgroundGeolocation) || null;
    }

    backgroundTrackingEnabled() {
        return localStorage.getItem('mapper-bg-tracking') !== 'off';
    }

    async startBackgroundTracking() {
        const plugin = this.backgroundPlugin();
        if (!plugin || !this.userId) return;
        // Always try to upload what is queued, even if the watcher is
        // already running (e.g. returning to the foreground).
        this.mergeQueuedIntoVisited();
        this.flushLocationQueue();
        if (this.bgWatcherId || this._bgStarting) return;
        if (!this.backgroundTrackingEnabled()) { renderBgDiagnostics(); return; }
        this._bgStarting = (async () => {
            try {
                this.bgWatcherId = await plugin.addWatcher(
                    {
                        backgroundMessage: 'Mapper is uncovering the map. Pause in Profile settings.',
                        backgroundTitle: 'Mapper',
                        requestPermissions: true,
                        stale: false,
                        distanceFilter: 75
                    },
                    (location, error) => {
                        if (error) {
                            this.recordBgDiagnostic({
                                lastError: `${new Date().toISOString()} ${error.code || ''} ${error.message || error}`.trim(),
                            });
                            if (error.code === 'NOT_AUTHORIZED' && !this.currentMarker) {
                                this.showLocationError('Location blocked — allow location to uncover the map');
                            }
                            renderBgDiagnostics();
                            return;
                        }
                        if (!location || !this.userId) return;
                        const ts = location.time
                            ? new Date(location.time).toISOString()
                            : new Date().toISOString();
                        this.recordBgDiagnostic({ lastBgPointAt: ts });
                        this.addVisitedLocation(location.latitude, location.longitude, ts);
                        renderBgDiagnostics();
                    }
                );
                this.recordBgDiagnostic({ watcherStartedAt: new Date().toISOString() });
            } catch (e) {
                this.bgWatcherId = null;
                this.recordBgDiagnostic({
                    lastError: `${new Date().toISOString()} ${(e && e.message) || e || 'watcher failed'}`,
                });
            } finally {
                this._bgStarting = null;
                renderBgDiagnostics();
            }
        })();
        return this._bgStarting;
    }

    async stopBackgroundTracking() {
        const plugin = this.backgroundPlugin();
        if (plugin && this.bgWatcherId) {
            try { await plugin.removeWatcher({ id: this.bgWatcherId }); } catch (e) { /* already gone */ }
        }
        this.bgWatcherId = null;
        renderBgDiagnostics();
    }

    // Returning to the foreground: show queued circles, upload them,
    // and restart the watcher if it died while backgrounded.
    onForegroundResume() {
        if (!this.userId) return;
        this.mergeQueuedIntoVisited();
        if (this._maskDirty) { this._maskDirty = false; this.updateMask(); }
        this.flushLocationQueue();
        if (this.backgroundPlugin() && this.backgroundTrackingEnabled() &&
            !this.bgWatcherId) {
            this.startBackgroundTracking();
        }
        renderBgDiagnostics();
    }

    addVisitedLocation(lat, lon, ts = null) {
        if (!this.userId) return;
        // Privacy bubbles: foreground, background and Shift+drag debug
        // all funnel through here, so nothing inside is ever recorded.
        if (this.isInPrivacyBubble(lat, lon)) return;
        // add location if not too close to prev
        const isNew = !this._lastTrackedLocation || this.calculateDistance(this._lastTrackedLocation.lat, this._lastTrackedLocation.lng, lat, lon) > 0.0001;

        if (isNew) {
            this._lastTrackedLocation = { lat, lng: lon };
            const pointTs = ts || new Date().toISOString();
            this.visitedLocations.push({ latlng: L.latLng(lat, lon), ts: pointTs });
            // No canvas redraw while backgrounded: it burns the short
            // background runtime the upload needs. Redraw on resume.
            if (document.hidden) this._maskDirty = true;
            else this.updateMask();
            this.saveLocationToDB(lat, lon, pointTs);
        }
    }

    calculateDistance(lat1, lon1, lat2, lon2) {
        return Math.sqrt(Math.pow(lat2 - lat1, 2) + Math.pow(lon2 - lon1, 2));
    }

    showLocationError(text) {
        if (this._locationErrorShown) return;
        this._locationErrorShown = true;
        if (typeof showFriendToast === 'function') showFriendToast(text);
    }

    locationError(error) {
        if (!this.currentMarker) {
            this.showLocationError(error && error.code === error.PERMISSION_DENIED
                ? 'Location blocked — allow location to uncover the map'
                : 'Location unavailable');
        }
        this.updateRecenterButton();
    }

    startTracking() {
        if (!this.userId || this.watchId !== null || !navigator.geolocation) return;
        if (!this.map) { this._startTrackingWhenReady = true; return; }
        this.stopGuestLocation();
        navigator.geolocation.getCurrentPosition(
            (position) => { if (this.userId) this.centerMapOnLocation(position.coords, true); },
            (error) => this.locationError(error)
        );
        this.watchId = navigator.geolocation.watchPosition(
            (position) => {
                if (!this.userId) return;
                const { latitude, longitude } = position.coords;
                this.addVisitedLocation(latitude, longitude);
                this.updateCurrentMarker(latitude, longitude);
            },
            (error) => this.locationError(error),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    }

    async showGuestLocationIfGranted() {
        if (this.userId || recoveryPending || this.currentMarker || this.guestWatchId !== null) return;
        if (!navigator.geolocation) return;
        let granted = false;
        try {
            if (navigator.permissions && navigator.permissions.query) {
                const status = await navigator.permissions.query({ name: 'geolocation' });
                granted = status.state === 'granted';
                if (status.state === 'denied') {
                    this.showLocationError('Location blocked — allow location to uncover the map');
                }
            }
        } catch (e) { /* Permissions API unavailable (e.g. iOS web view): wait for a tap */ }
        if (granted && !this.userId && !recoveryPending) this.requestGuestLocation();
    }

    requestGuestLocation() {
        if (this.userId || recoveryPending || !navigator.geolocation) return;
        if (!this.map) { this._guestLocationWhenReady = true; return; }
        if (this.currentMarker) { this.recenterOnLocation(); return; }
        this._guestLocationRequested = true;
        navigator.geolocation.getCurrentPosition(
            (position) => { if (!this.userId) this.centerMapOnLocation(position.coords, false); },
            (error) => this.locationError(error)
        );
        if (this.guestWatchId === null) {
            this.guestWatchId = navigator.geolocation.watchPosition(
                (position) => {
                    if (this.userId) return;
                    const { latitude, longitude } = position.coords;
                    this.updateCurrentMarker(latitude, longitude);
                },
                (error) => this.locationError(error),
                { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
            );
        }
    }

    stopGuestLocation() {
        if (this.guestWatchId !== null && navigator.geolocation) {
            navigator.geolocation.clearWatch(this.guestWatchId);
        }
        this.guestWatchId = null;
    }

    stopForegroundTracking() {
        if (this.watchId !== null && navigator.geolocation) {
            navigator.geolocation.clearWatch(this.watchId);
        }
        this.watchId = null;
        this.stopGuestLocation();
        if (this.currentMarker && this.map) this.map.removeLayer(this.currentMarker);
        this.currentMarker = null;
        this.hideTooltip();
        this.updateRecenterButton();
    }

    centerMapOnLocation(coords, record = !!this.userId) {
        if (!this.map) return;
        // One initial zoom on the very first location fix; after that
        // centering never changes zoom again.
        if (!this._centeredOnce) {
            this._centeredOnce = true;
            this.map.setView([coords.latitude, coords.longitude],
                Math.max(this.map.getZoom(), 15));
        } else {
            panMapTo(this.map, [coords.latitude, coords.longitude], false);
        }
        if (record) this.addVisitedLocation(coords.latitude, coords.longitude);
        this.updateCurrentMarker(coords.latitude, coords.longitude);
        this.updateRecenterButton();
    }

    recenterOnLocation() {
        if (!this.map || !this.currentMarker) return;
        panMapTo(this.map, this.currentMarker.getLatLng());
        // Pan ends with moveend; update now too so the button state is
        // correct even if the animation is interrupted.
        setTimeout(() => this.updateRecenterButton(), 500);
    }

    updateRecenterButton() {
        const btn = document.getElementById('recenter-btn');
        if (!btn) return;
        let centered = false;
        if (this.map && this.currentMarker) {
            const markerPoint = this.map.latLngToContainerPoint(this.currentMarker.getLatLng());
            const size = this.map.getSize();
            const dx = markerPoint.x - size.x / 2;
            const dy = markerPoint.y - size.y / 2;
            centered = Math.sqrt(dx * dx + dy * dy) <= 24;
        }
        btn.classList.toggle('is-centered', centered);
        btn.setAttribute('aria-hidden', centered ? 'true' : 'false');
        btn.tabIndex = centered ? -1 : 0;
    }

    setMarkerProfile(profile) {
        this.markerProfile = profile || null;
        if (this.currentMarker) this.currentMarker.setIcon(this.locationIcon());
    }

    locationIcon() {
        const profile = this.markerProfile;
        const color = /^#[0-9a-f]{6}$/i.test(profile?.color || '') ? profile.color : '#1d6a43';
        let inner;
        if (profile?.avatar_url) {
            const src = String(profile.avatar_url).replace(/"/g, '%22');
            inner = `<img src="${src}" alt="" draggable="false" />`;
        } else if (profile?.username) {
            const initial = profile.username.trim().charAt(0).toUpperCase() || '?';
            inner = `<span style="background:${color};color:${getContrastColor(color)}">${initial}</span>`;
        } else {
            inner = `<span class="location-pointer-dot"></span>`;
        }
        const skin = this.userId ? currentSkin() : 'plain';
        return L.divIcon({
            className: 'location-pointer-icon',
            html: `<div class="location-pointer skin-${skin}${isDarkColor(color) ? ' is-dark' : ''}" style="--pointer-color:${color}"><span class="location-pointer-pulse"></span><span class="location-pointer-face">${inner}</span></div>`,
            iconSize: [42, 42],
            iconAnchor: [21, 21],
        });
    }

    setupZoomButtons() {
        const inBtn = document.getElementById('zoom-in-btn');
        const outBtn = document.getElementById('zoom-out-btn');
        if (inBtn) inBtn.addEventListener('click', () => this.map && this.map.zoomIn());
        if (outBtn) outBtn.addEventListener('click', () => this.map && this.map.zoomOut());
        this.updateZoomButtons();
    }

    updateZoomButtons() {
        if (!this.map) return;
        const inBtn = document.getElementById('zoom-in-btn');
        const outBtn = document.getElementById('zoom-out-btn');
        if (inBtn) inBtn.disabled = this.map.getZoom() >= this.map.getMaxZoom();
        if (outBtn) outBtn.disabled = this.map.getZoom() <= this.map.getMinZoom();
    }

    updateCurrentMarker(lat, lon) {
        if (!this.map) return;
        this._locationErrorShown = false;
        if (this.currentMarker) {
            this.currentMarker.setLatLng([lat, lon]);
        } else {
            // One marker only, in Leaflet's marker pane above the fog:
            // Leaflet anchors it to the map through pan/zoom/hold, and the
            // face is the person's profile picture (or initial).
            this.currentMarker = L.marker([lat, lon], {
                icon: this.locationIcon(),
                keyboard: false,
                title: 'Your location',
            }).addTo(this.map);

            // DEBUG: Shift+drag the dot to test dots appearing (desktop)
            let isDragging = false;
            this.currentMarker.on('mousedown', (e) => {
                if (this.userId && e.originalEvent.shiftKey) {
                    isDragging = true;
                    this.map.dragging.disable();
                    L.DomEvent.preventDefault(e.originalEvent);
                }
            });
            this.map.on('mousemove', (e) => {
                if (isDragging) {
                    this.currentMarker.setLatLng(e.latlng);
                    this.addVisitedLocation(e.latlng.lat, e.latlng.lng);
                    gameOnPlayerMove();
                }
            });
            this.map.on('mouseup', () => {
                if (isDragging) this.map.dragging.enable();
                isDragging = false;
            });
            // END DEBUG
        }
        this.updateRecenterButton();
        gameOnPlayerMove();
    }

}

// ---- places, reactions, sharing, toast, confirm ---------------------
function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

function formatCoords(lat, lng) {
    return `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
}

function formatDotDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return d.toLocaleString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit',
    });
}

// Per-friend sharing settings, synced to sharing_settings (schema
// v2). Two localStorage caches per user: mapper-sharing:<uid> is what
// I share with each friend (the toggles in Profile), and
// mapper-sharing-incoming:<uid> is what each friend shares with me,
// which is what gets enforced here — a friend who turned circles or
// current location off for me is hidden on this device and in the
// share photo. "Include privacy bubbles" only controls my own
// bubbles in my share photo: privacy_bubbles rows are own-only in
// the schema, so a friend's bubbles can never be fetched here.
const SHARING_DEFAULTS = { currentLocation: true, circles: true, privacyBubbles: false };
let _sharingCache = { key: null, value: {} };
let _sharingIncomingCache = { key: null, value: {} };
function sharingStorageKey() {
    const id = (currentProfile && currentProfile.id) || (tracker && tracker.userId);
    return id ? `mapper-sharing:${id}` : null;
}
function sharingIncomingStorageKey() {
    const id = (currentProfile && currentProfile.id) || (tracker && tracker.userId);
    return id ? `mapper-sharing-incoming:${id}` : null;
}
function loadSharingCache(key, cache) {
    if (!key) return {};
    if (cache.key === key) return cache.value;
    let value = {};
    try {
        const raw = JSON.parse(localStorage.getItem(key) || '{}');
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) value = raw;
    } catch (e) { /* storage unavailable */ }
    cache.key = key;
    cache.value = value;
    return value;
}
function saveSharingCache(key, cache, value) {
    if (!key) return;
    cache.key = key;
    cache.value = value;
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch (e) { /* storage unavailable */ }
}
function loadSharingSettings() {
    return loadSharingCache(sharingStorageKey(), _sharingCache);
}
function saveSharingSettings(all) {
    saveSharingCache(sharingStorageKey(), _sharingCache, all);
}
function loadIncomingSharingSettings() {
    return loadSharingCache(sharingIncomingStorageKey(), _sharingIncomingCache);
}
function saveIncomingSharingSettings(all) {
    saveSharingCache(sharingIncomingStorageKey(), _sharingIncomingCache, all);
}
function sharingSettingFrom(all, friendId, setting) {
    const stored = all[friendId];
    if (stored && typeof stored[setting] === 'boolean') return stored[setting];
    return SHARING_DEFAULTS[setting];
}
function getSharingSetting(friendId, setting) {
    return sharingSettingFrom(loadSharingSettings(), friendId, setting);
}
function getIncomingSharingSetting(friendId, setting) {
    return sharingSettingFrom(loadIncomingSharingSettings(), friendId, setting);
}
function setSharingSetting(friendId, setting, value) {
    if (!sharingStorageKey()) return;
    const all = { ...loadSharingSettings() };
    all[friendId] = { ...(all[friendId] || {}), [setting]: !!value };
    saveSharingSettings(all);
    enqueueSync({ type: 'sharing-upsert', friendId, settings: {
        currentLocation: getSharingSetting(friendId, 'currentLocation'),
        circles: getSharingSetting(friendId, 'circles'),
        privacyBubbles: getSharingSetting(friendId, 'privacyBubbles'),
    } });
}
function includePrivacyBubblesInShare() {
    return Object.values(loadSharingSettings())
        .some(s => s && s.privacyBubbles === true);
}

function fillAvatar(el, user) {
    const color = /^#[0-9a-f]{6}$/i.test(user?.color || '') ? user.color : '#9ed3af';
    el.style.background = color;
    el.style.color = getContrastColor(color);
    el.innerHTML = '';
    if (user?.avatar_url) {
        const img = document.createElement('img');
        img.src = user.avatar_url;
        img.alt = '';
        el.appendChild(img);
    } else {
        el.textContent = (user?.username || '?').trim().charAt(0).toUpperCase() || '?';
    }
}

async function renderSharingSettings() {
    const list = document.getElementById('sharing-list');
    const empty = document.getElementById('sharing-empty');
    if (!list || !currentProfile) return;
    const forUser = currentProfile.id;
    const friendships = await loadFriends(forUser);
    if (!currentProfile || currentProfile.id !== forUser) return;
    list.innerHTML = '';
    const toggles = [
        ['currentLocation', 'Show current location'],
        ['circles', 'Show circles'],
        ['privacyBubbles', 'Include privacy bubbles'],
    ];
    for (const friendship of friendships) {
        const friendId = friendship.user_id_1 === forUser
            ? friendship.user_id_2 : friendship.user_id_1;
        const friend = (friendship.user_id_1 === forUser
            ? friendship.friend2 : friendship.friend1) || {};
        const card = document.createElement('div');
        card.className = 'sharing-friend';
        const head = document.createElement('div');
        head.className = 'sharing-friend-head';
        const avatar = document.createElement('span');
        avatar.className = 'sharing-avatar';
        fillAvatar(avatar, friend);
        const name = document.createElement('span');
        name.className = 'sharing-friend-name';
        name.textContent = friend.username || 'Friend';
        head.append(avatar, name);
        card.appendChild(head);
        for (const [setting, label] of toggles) {
            const row = document.createElement('div');
            row.className = 'slider-btn sharing-toggle';
            row.dataset.friendId = friendId;
            row.dataset.setting = setting;
            const labelEl = document.createElement('span');
            labelEl.className = 'slider-label';
            labelEl.textContent = label;
            const switchEl = document.createElement('span');
            switchEl.className = 'slider-switch';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = getSharingSetting(friendId, setting);
            input.setAttribute('aria-label', `${label} — ${friend.username || 'friend'}`);
            const round = document.createElement('span');
            round.className = 'slider-round';
            switchEl.append(input, round);
            row.append(labelEl, switchEl);
            row.addEventListener('click', (e) => {
                if (e.target !== input) input.checked = !input.checked;
                setSharingSetting(friendId, setting, input.checked);
            });
            card.appendChild(row);
        }
        list.appendChild(card);
    }
    if (empty) empty.style.display = friendships.length ? 'none' : '';
}

// background-tracking diagnostics (native app only)
function renderBgDiagnostics() {
    const box = document.getElementById('bg-diagnostics');
    if (!box) return;
    const cap = window.Capacitor;
    const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform() &&
        cap.Plugins && cap.Plugins.BackgroundGeolocation);
    box.classList.toggle('hidden', !native || !currentProfile);
    if (!native || !tracker) return;
    const d = tracker.getBgDiagnostics();
    const fmt = (iso) => iso ? formatDotDate(iso) : '—';
    document.getElementById('bg-diag-watcher').textContent = d.watcherOn ? 'On' : 'Off';
    document.getElementById('bg-diag-last-point').textContent = fmt(d.lastBgPointAt);
    document.getElementById('bg-diag-queue').textContent = String(d.queued);
    document.getElementById('bg-diag-last-upload').textContent = fmt(d.lastUploadAt);
    const errEl = document.getElementById('bg-diag-last-error');
    if (d.lastError) {
        const [when, ...rest] = d.lastError.split(' ');
        errEl.textContent = `${formatDotDate(when)} ${rest.join(' ')}`.trim();
    } else {
        errEl.textContent = '—';
    }
}
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && tracker) tracker.onForegroundResume();
});
window.addEventListener('pageshow', () => {
    if (tracker) tracker.onForegroundResume();
});

// dot card (friend circle tap: name, date, like + reactions)
let _openDot = null;
let _dotReactionRows = []; // schema-v2 dot_reactions visible to me
function openDotCard(dot) {
    if (!dot || !tracker) return;
    _openDot = dot;
    document.getElementById('dot-card-name').textContent = dot.username || 'Friend';
    document.getElementById('dot-card-date').textContent = formatDotDate(dot.ts);
    fillAvatar(document.getElementById('dot-card-avatar'), dot);
    renderDotReactions();
    document.getElementById('dot-card').classList.remove('hidden');
}
function closeDotCard() {
    _openDot = null;
    const card = document.getElementById('dot-card');
    if (card) card.classList.add('hidden');
}
function renderDotReactions() {
    if (!_openDot || !tracker) return;
    const state = tracker.getDotReaction(_openDot);
    const me = localUserId();
    document.querySelectorAll('.dot-reaction').forEach(btn => {
        const reaction = btn.dataset.reaction;
        const active = reaction === 'like' ? state.like : state.reaction === reaction;
        btn.classList.toggle('active', !!active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        // RLS only exposes my own reactions on a friend's dot (and
        // friends' reactions on mine), so this count is mine plus any
        // already-synced rows for this exact dot.
        let count = 0;
        let mineCounted = false;
        for (const row of _dotReactionRows) {
            if (row.friend_id !== _openDot.friendId || row.reaction !== reaction) continue;
            if (Math.abs(row.lat - _openDot.lat) > 1e-9
                || Math.abs(row.lng - _openDot.lng) > 1e-9) continue;
            const rowTs = row.dot_ts ? Date.parse(row.dot_ts) : null;
            const dotTs = _openDot.ts ? Date.parse(_openDot.ts) : null;
            if (rowTs !== dotTs) continue;
            count++;
            if (row.user_id === me) mineCounted = true;
        }
        if (active && !mineCounted) count++;
        if (!active && mineCounted) count--;
        btn.querySelector('.dot-reaction-count').textContent =
            count > 0 ? String(count) : '';
    });
}
document.querySelectorAll('.dot-reaction').forEach(btn => {
    btn.addEventListener('click', () => {
        if (!_openDot || !tracker) return;
        tracker.toggleDotReaction(_openDot, btn.dataset.reaction);
        renderDotReactions();
    });
});
document.getElementById('dot-card-close').addEventListener('click', closeDotCard);

// places panel + tap-to-add + long-press menu
function openPlacesPanel() {
    if (!currentProfile) { window.openMapperAuth(false); return; }
    closeGamesPanel();
    if (tracker) tracker.renderPlacesList();
    document.getElementById('places-panel').classList.remove('hidden');
}
function closePlacesPanel() {
    document.getElementById('places-panel').classList.add('hidden');
}
document.getElementById('places-btn').addEventListener('click', openPlacesPanel);
document.getElementById('places-close').addEventListener('click', closePlacesPanel);
document.getElementById('add-favourite-on-map').addEventListener('click', () => {
    closePlacesPanel();
    if (tracker) tracker.setPlaceMode('favourites');
});
document.getElementById('add-want-to-go-on-map').addEventListener('click', () => {
    closePlacesPanel();
    if (tracker) tracker.setPlaceMode('wantToGo');
});
document.getElementById('place-mode-cancel').addEventListener('click', () => {
    if (tracker) tracker.setPlaceMode(null);
});
function showMapPlaceMenu(originalEvent) {
    const menu = document.getElementById('map-place-menu');
    menu.classList.remove('hidden');
    const x = originalEvent ? originalEvent.clientX : window.innerWidth / 2;
    const y = originalEvent ? originalEvent.clientY : window.innerHeight / 2;
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - 204))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - 196))}px`;
}
function hideMapPlaceMenu() {
    const menu = document.getElementById('map-place-menu');
    if (menu) menu.classList.add('hidden');
    if (tracker) tracker._mapPlaceLatLng = null;
}
function mapPlaceAction(kind) {
    const ll = tracker && tracker._mapPlaceLatLng;
    hideMapPlaceMenu();
    if (!ll || !tracker) return;
    if (kind === 'visited') {
        tracker.addManualVisited(ll.lat, ll.lng);
    } else {
        tracker.addPlace(kind, formatCoords(ll.lat, ll.lng), ll.lat, ll.lng);
        openPlacesPanel();
    }
}
document.getElementById('map-place-visited').addEventListener('click', () => mapPlaceAction('visited'));
document.getElementById('map-place-favourite').addEventListener('click', () => mapPlaceAction('favourites'));
document.getElementById('map-place-want').addEventListener('click', () => mapPlaceAction('wantToGo'));
document.getElementById('map-place-note').addEventListener('click', () => {
    const ll = tracker && tracker._mapPlaceLatLng;
    hideMapPlaceMenu();
    if (ll) openNoteEditor({ lat: ll.lat, lng: ll.lng, placeName: formatCoords(ll.lat, ll.lng) });
});
document.getElementById('map-place-cancel').addEventListener('click', hideMapPlaceMenu);

// confirmation dialog (promise-based, replaces native confirm)
let _confirmResolve = null;
function confirmDialog({ title, message, confirmLabel = 'Remove' }) {
    return new Promise(resolve => {
        _confirmResolve = resolve;
        document.getElementById('confirm-title').textContent = title;
        document.getElementById('confirm-message').textContent = message;
        document.getElementById('confirm-ok').textContent = confirmLabel;
        document.getElementById('confirm-dialog').classList.remove('hidden');
        document.getElementById('confirm-cancel').focus();
    });
}
function settleConfirm(value) {
    document.getElementById('confirm-dialog').classList.add('hidden');
    if (_confirmResolve) { _confirmResolve(value); _confirmResolve = null; }
}
document.getElementById('confirm-cancel').addEventListener('click', () => settleConfirm(false));
document.getElementById('confirm-ok').addEventListener('click', () => settleConfirm(true));
document.getElementById('confirm-dialog').addEventListener('click', (e) => {
    if (e.target.id === 'confirm-dialog') settleConfirm(false);
});

// friend-request toast
let _toastTimer = null;
function showFriendToast(text) {
    const toast = document.getElementById('friend-toast');
    document.getElementById('friend-toast-text').textContent = text;
    toast.classList.remove('hidden');
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(hideFriendToast, 9000);
}
function hideFriendToast() {
    clearTimeout(_toastTimer);
    document.getElementById('friend-toast').classList.add('hidden');
}
document.getElementById('friend-toast-close').addEventListener('click', hideFriendToast);
document.getElementById('friend-toast-view').addEventListener('click', async () => {
    hideFriendToast();
    if (!currentProfile) return;
    await openFriendsModal();
    document.getElementById('tab-requests').click();
});


function resetSignedOutUi() {
    stopFriendRequestPolling();
    hideFriendToast();
    closeDotCard();
    closePlacesPanel();
    closeGamesPanel();
    stopGame();
    hideMapPlaceMenu();
    _sharingCache = { key: null, value: {} };
    _sharingIncomingCache = { key: null, value: {} };
    if (tracker) {
        tracker.setPlaceMode(null);
        tracker.renderFriendIcons();
        tracker.renderPlaces();
    }
}

// friending
async function sendFriendRequest(fromUserId, toUsername) {
    try {
        const { data: recipientData, error: recipientError } = await sb.from('profiles').select('id').ilike('username', toUsername.replace(/[\\%_]/g, '\\$&'));
        
        if (recipientError) {
            return { error: 'Database error: ' + recipientError.message };
        }
        
        if (!recipientData || recipientData.length === 0) {
            return { error: 'User not found' };
        }
        
        const toUserId = recipientData[0].id;
        
        if (toUserId === fromUserId) {
            return { error: 'Cannot send request to yourself' };
        }
        
        const user1 = fromUserId < toUserId ? fromUserId : toUserId;
        const user2 = fromUserId < toUserId ? toUserId : fromUserId;
        
        const { data: existingFriendship } = await sb.from('friends').select('id').eq('user_id_1', user1).eq('user_id_2', user2);
        
        if (existingFriendship && existingFriendship.length > 0) {
            return { error: 'Already friends with this user' };
        }
        
        const { data: existingRequest } = await sb.from('friend_requests').select('id').eq('from_user_id', fromUserId).eq('to_user_id', toUserId).eq('status', 'pending');
        
        if (existingRequest && existingRequest.length > 0) {
            return { error: 'Request already sent to this user' };
        }
        
        const { error } = await sb.from('friend_requests').insert({
            from_user_id: fromUserId,
            to_user_id: toUserId,
            status: 'pending',
            created_at: new Date().toISOString()
        });
        
        if (error) {
            return { error: error.message };
        }
        
        return { success: true };
    } catch (e) {
        return { error: e.message };
    }
}

async function loadFriendRequests(userId) {
    try {
        const { data, error } = await sb.from('friend_requests').select('id, from_user_id, from:from_user_id(username, color, avatar_url)').eq('to_user_id', userId).eq('status', 'pending').order('created_at', { ascending: false });
        
        if (error) {
            return [];
        }
        
        return data || [];
    } catch (e) {
        return [];
    }
}

async function loadPendingSentRequests(userId) {
    try {
        const { data, error } = await sb.from('friend_requests').select('id, to_user_id, to:to_user_id(username, color, avatar_url)').eq('from_user_id', userId).eq('status', 'pending').order('created_at', { ascending: false });
        
        if (error) {
            return [];
        }
        
        return data || [];
    } catch (e) {
        return [];
    }
}

async function cancelFriendRequest(requestId) {
    try {
        const { error } = await sb.from('friend_requests').delete().eq('id', requestId);
        
        if (error) {
            return { error: error.message };
        }
        
        return { success: true };
    } catch (e) {
        return { error: e.message };
    }
}

async function acceptFriendRequest(requestId, fromUserId, toUserId) {
    try {
        const user1 = fromUserId < toUserId ? fromUserId : toUserId;
        const user2 = fromUserId < toUserId ? toUserId : fromUserId;

        // create the friendship first so a failure doesn't leave an accepted request with no friend
        const { error: friendError } = await sb.from('friends').insert({
            user_id_1: user1,
            user_id_2: user2
        });

        if (friendError) {
            return { error: friendError.message };
        }

        const { error: updateError } = await sb.from('friend_requests').update({ status: 'accepted' }).eq('id', requestId);

        if (updateError) {
            return { error: updateError.message };
        }

        return { success: true };
    } catch (e) {
        return { error: e.message };
    }
}

async function rejectFriendRequest(requestId) {
    try {
        const { error } = await sb.from('friend_requests').update({ status: 'rejected' }).eq('id', requestId);
        
        if (error) {
            return { error: error.message };
        }
        
        return { success: true };
    } catch (e) {
        return { error: e.message };
    }
}

async function loadFriends(userId) {
    try {
        let { data, error } = await sb.from('friends').select('id, user_id_1, user_id_2, friend1:user_id_1(username, color, avatar_url, dot_skin), friend2:user_id_2(username, color, avatar_url, dot_skin)').or(`user_id_1.eq.${userId},user_id_2.eq.${userId}`);
        if (error && isMissingTableError(error)) {
            ({ data, error } = await sb.from('friends').select('id, user_id_1, user_id_2, friend1:user_id_1(username, color, avatar_url), friend2:user_id_2(username, color, avatar_url)').or(`user_id_1.eq.${userId},user_id_2.eq.${userId}`));
        }
        
        if (error) {
            console.error('Friends load error:', error);
            return [];
        }
        
        return data || [];
    } catch (e) {
        console.error('Friends load exception:', e);
        return [];
    }
}

async function removeFriend(friendshipId) {
    try {
        const { error } = await sb.from('friends').delete().eq('id', friendshipId);
        
        if (error) {
            return { error: error.message };
        }
        
        return { success: true };
    } catch (e) {
        return { error: e.message };
    }
}

// Friend-request badge + toast. Polls while signed in; requests that
// already existed at sign-in only set the badge, new ones toast.
let _knownRequestIds = null; // null until the first fetch for this user
let _friendRequestPollTimer = null;
const FRIEND_REQUEST_POLL_MS = 30000;

function setFriendRequestBadge(count) {
    const badge = document.getElementById('friend-request-badge');
    if (!badge) return;
    badge.textContent = count > 0 ? String(count) : '';
    badge.classList.toggle('hidden', count === 0);
}

async function pollFriendRequests() {
    if (!currentProfile) return;
    const forUser = currentProfile.id;
    const requests = await loadFriendRequests(forUser);
    if (!currentProfile || currentProfile.id !== forUser) return;
    setFriendRequestBadge(requests.length);
    const ids = new Set(requests.map(r => String(r.id)));
    if (_knownRequestIds === null) {
        _knownRequestIds = ids; // pre-existing: badge only, no toast
        return;
    }
    const fresh = requests.filter(r => !_knownRequestIds.has(String(r.id)));
    _knownRequestIds = ids;
    if (fresh.length === 1) {
        const name = fresh[0].from?.username;
        showFriendToast(name ? `Friend request from ${name}` : 'New friend request');
    } else if (fresh.length > 1) {
        showFriendToast(`${fresh.length} new friend requests`);
    }
}

async function updateFriendRequestBadge() {
    if (!currentProfile) return;
    await pollFriendRequests();
}

function startFriendRequestPolling() {
    stopFriendRequestPolling();
    _knownRequestIds = null;
    pollFriendRequests();
    _friendRequestPollTimer = setInterval(() => {
        if (!document.hidden) pollFriendRequests();
    }, FRIEND_REQUEST_POLL_MS);
}
function stopFriendRequestPolling() {
    if (_friendRequestPollTimer) clearInterval(_friendRequestPollTimer);
    _friendRequestPollTimer = null;
    _knownRequestIds = null;
    setFriendRequestBadge(0);
}
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && currentProfile && _friendRequestPollTimer) {
        pollFriendRequests();
    }
});

async function openFriendsModal() {
    document.getElementById('add-friend-modal').style.display = 'flex';
    document.getElementById('friend-username').value = '';
    document.getElementById('friend-status').textContent = '';
    
    const pendingSent = await loadPendingSentRequests(currentProfile.id);
    const pendingSentList = document.getElementById('pending-sent-list');
    const noPendingSentMsg = document.getElementById('no-pending-sent-message');
    
    pendingSentList.innerHTML = '';
    
    if (pendingSent.length === 0) {
        noPendingSentMsg.style.display = 'flex';
    } else {
        noPendingSentMsg.style.display = 'none';
        for (const request of pendingSent) {
            const toUser = request.to || {};
            const pendingDiv = document.createElement('div');
            pendingDiv.className = 'pending-sent-item';
            
            const userInfo = document.createElement('div');
            userInfo.className = 'pending-sent-info';
            
            const avatar = document.createElement('div');
            avatar.className = 'pending-sent-avatar';
            fillAvatar(avatar, toUser);
            
            const username = document.createElement('span');
            username.className = 'pending-sent-username';
            username.textContent = toUser.username || 'Unknown';
            
            userInfo.appendChild(avatar);
            userInfo.appendChild(username);
            
            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'pending-sent-cancel';
            cancelBtn.textContent = '✕ Cancel';
            cancelBtn.addEventListener('click', async () => {
                await cancelFriendRequest(request.id);
                openFriendsModal();
            });
            
            pendingDiv.appendChild(userInfo);
            pendingDiv.appendChild(cancelBtn);
            pendingSentList.appendChild(pendingDiv);
        }
    }
    
    const requests = await loadFriendRequests(currentProfile.id);
    const requestsList = document.getElementById('requests-list');
    const noRequestsMsg = document.getElementById('no-requests-message');
    
    requestsList.innerHTML = '';
    
    if (requests.length === 0) {
        noRequestsMsg.style.display = 'flex';
    } else {
        noRequestsMsg.style.display = 'none';
        for (const request of requests) {
            const fromUser = request.from || {};
            const requestDiv = document.createElement('div');
            requestDiv.className = 'friend-request-item';
            
            const userInfo = document.createElement('div');
            userInfo.className = 'friend-request-info';
            
            const avatar = document.createElement('div');
            avatar.className = 'friend-request-avatar';
            fillAvatar(avatar, fromUser);
            
            const username = document.createElement('span');
            username.className = 'friend-request-username';
            username.textContent = fromUser.username || 'Unknown';
            
            userInfo.appendChild(avatar);
            userInfo.appendChild(username);
            
            const buttons = document.createElement('div');
            buttons.className = 'friend-request-buttons';
            
            const acceptBtn = document.createElement('button');
            acceptBtn.className = 'friend-request-accept';
            acceptBtn.textContent = '✓ Accept';
            acceptBtn.addEventListener('click', async () => {
                await acceptFriendRequest(request.id, request.from_user_id, currentProfile.id);
                openFriendsModal();
            });
            
            const rejectBtn = document.createElement('button');
            rejectBtn.className = 'friend-request-reject';
            rejectBtn.textContent = '✕ Reject';
            rejectBtn.addEventListener('click', async () => {
                await rejectFriendRequest(request.id);
                openFriendsModal();
            });
            
            buttons.appendChild(acceptBtn);
            buttons.appendChild(rejectBtn);
            
            requestDiv.appendChild(userInfo);
            requestDiv.appendChild(buttons);
            requestsList.appendChild(requestDiv);
        }
    }
    
    const friends = await loadFriends(currentProfile.id);
    const friendsList = document.getElementById('friends-list');
    const noFriendsMsg = document.getElementById('no-friends-message');
    
    friendsList.innerHTML = '';
    
    if (friends.length === 0) {
        const noFriendsMessages = [
            'No friends yet',
            'Add a friend by their username to see where they\'ve been!',
            'Maybe you\'ve visited the same place without knowing...',
            'Your map is better with friends on it.'
        ];
        noFriendsMsg.textContent = noFriendsMessages[Math.floor(Math.random() * noFriendsMessages.length)];
        noFriendsMsg.style.display = 'flex';
    } else {
        noFriendsMsg.style.display = 'none';
        for (const friendship of friends) {
            const friend = (friendship.user_id_1 === currentProfile.id ? friendship.friend2 : friendship.friend1) || {};
            
            const friendDiv = document.createElement('div');
            friendDiv.className = 'friend-item';
            
            const friendInfo = document.createElement('div');
            friendInfo.className = 'friend-info';
            
            const avatar = document.createElement('div');
            avatar.className = 'friend-avatar';
            fillAvatar(avatar, friend);
            
            const friendUsername = document.createElement('span');
            friendUsername.className = 'friend-username';
            friendUsername.textContent = friend.username || 'Unknown';
            
            friendInfo.appendChild(avatar);
            friendInfo.appendChild(friendUsername);
            
            const removeBtn = document.createElement('button');
            removeBtn.className = 'friend-remove';
            removeBtn.textContent = '✕ Remove';
            removeBtn.addEventListener('click', async () => {
                const name = friend.username || 'this friend';
                const ok = await confirmDialog({
                    title: `Remove ${name}?`,
                    message: `${name} will be removed from your friends.`,
                    confirmLabel: 'Remove',
                });
                if (!ok) return;
                await removeFriend(friendship.id);
                if (tracker) {
                    const friendId = friendship.user_id_1 === currentProfile.id
                        ? friendship.user_id_2 : friendship.user_id_1;
                    delete tracker.friendsLocations[friendId];
                    tracker.renderFriendIcons();
                    tracker.updateMask();
                }
                openFriendsModal();
            });
            
            friendDiv.appendChild(friendInfo);
            friendDiv.appendChild(removeBtn);
            friendsList.appendChild(friendDiv);
        }
    }
    updateFriendRequestBadge();
}

let _lastSignedInUserId = null;
sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
        recoveryPending = true;
        showRecoveryForm();
    } else if (event === 'SIGNED_IN' && session) {
        if (recoveryPending) { showRecoveryForm(); return; }
        if (_lastSignedInUserId === session.user.id) return;
        _lastSignedInUserId = session.user.id;
        document.getElementById('auth-screen').style.display = 'none';
        document.getElementById('app-screen').style.display = 'flex';
        if (window.setMapperChrome) window.setMapperChrome(true);

        if (tracker) {
            tracker.stopGuestLocation();
            tracker.userId = session.user.id;
            tracker.loadPrivacyBubbles();
            tracker.renderPrivacyBubbles();
            tracker.visitedLocations = [];
            tracker.friendsLocations = {};
            tracker._lastTrackedLocation = null;
            tracker.renderFriendIcons();
            tracker.renderPlaces();
        }

        currentProfile = await loadProfile(session.user.id);
        if (!currentProfile) {
            currentProfile = { id: session.user.id, username: 'User', color: '#ffffff' };
        }
        
        if (tracker) {
            document.getElementById('map-loading').style.display = 'flex';
            try {
                await tracker.loadLocationsFromDB();
                tracker.setColor(currentProfile?.color || '#ffffff');
            } finally {
                document.getElementById('map-loading').style.display = 'none';
            }
        }
        if (window.setMapperChrome) window.setMapperChrome(true);
        updateProfileButton(currentProfile);
        if (tracker) tracker.renderPlaces();
        refreshLocalSurfaces();
        startFriendRequestPolling();
        if (tracker) {
            tracker.startTracking();
            tracker.startBackgroundTracking();
        }
    } else if (event === 'SIGNED_OUT') {
        document.getElementById('auth-screen').style.display = 'none';
        document.getElementById('app-screen').style.display = 'flex';
        document.getElementById('profile-modal').style.display = 'none';
        document.getElementById('add-friend-modal').style.display = 'none';
        document.getElementById('menu-dropdown').classList.add('hidden');
        if (window.setMapperChrome) window.setMapperChrome(false);

        if (tracker) {
            tracker.cancelBubbleEdit();
            tracker.stopForegroundTracking();
            tracker.stopBackgroundTracking();
            tracker.userId = null;
            tracker.loadPrivacyBubbles();
            tracker.renderPrivacyBubbles();
            tracker.visitedLocations = [];
            tracker.friendsLocations = {};
            tracker._lastTrackedLocation = null;
            tracker.setColor('#ffffff');
            tracker.updateMask();
        }
        
        // reset the friends toggle so the next account starts with it off
        const fSlider = document.getElementById('show-friends-slider');
        if (fSlider) fSlider.checked = false;
        const fStatus = document.getElementById('show-friends-status');
        if (fStatus) fStatus.textContent = 'OFF';

        _lastSignedInUserId = null;
        currentProfile = null;
        refreshLocalSurfaces();
        resetSignedOutUi();
        updateProfileButton(null);
    }
});


// ---- share photo ----------------------------------------------------
// Share is a photo of a chosen map area: drag/resize the box, zoom/pan
// the map behind it, pick a date range, export tiles + fog/circles to
// an image. No QR code, no share link. (Old share.html links still work
// for anyone who has one; nothing here creates new ones.)
const shareState = {
    open: false,
    box: null,          // {x, y, w, h} in client px
    preset: 'all',
    blob: null,
    file: null,
    previewUrl: null,
};

function shareDateRange() {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    switch (shareState.preset) {
        case 'today': {
            const start = new Date(); start.setHours(0, 0, 0, 0);
            return { from: start.getTime(), to: now, label: 'Today' };
        }
        case 'week': return { from: now - 7 * day, to: now, label: 'Last 7 days' };
        case 'month': return { from: now - 30 * day, to: now, label: 'Last 30 days' };
        case 'custom': {
            const fromVal = document.getElementById('share-from').value;
            const toVal = document.getElementById('share-to').value;
            const from = fromVal ? new Date(fromVal + 'T00:00:00').getTime() : -Infinity;
            const to = toVal ? new Date(toVal + 'T23:59:59.999').getTime() : Infinity;
            const fmt = v => new Date(v + 'T00:00:00').toLocaleDateString(undefined,
                { month: 'short', day: 'numeric', year: 'numeric' });
            const label = fromVal && toVal ? `${fmt(fromVal)} – ${fmt(toVal)}`
                : fromVal ? `From ${fmt(fromVal)}` : toVal ? `Until ${fmt(toVal)}` : '';
            return { from, to, label };
        }
        default: return { from: -Infinity, to: Infinity, label: '' };
    }
}

function sharePeople() {
    const people = [];
    if (tracker) {
        for (const friendId in tracker.friendsLocations) {
            if (!getIncomingSharingSetting(friendId, 'circles')) continue;
            const friend = tracker.friendsLocations[friendId];
            people.push({ color: friend.color, locations: friend.locations });
        }
        const dim = tracker.visitedLocations.filter(loc => tracker.pointInBubble(loc));
        if (dim.length) {
            people.push({ color: tracker.color, locations: dim, alpha: 0.1 });
        }
        people.push({ color: tracker.color,
            locations: tracker.visitedLocations.filter(loc => !tracker.pointInBubble(loc)) });
    }
    return people;
}

function applyShareDateFilter() {
    if (!tracker) return;
    const range = shareDateRange();
    tracker._dateFilter = shareState.preset === 'all' ? null : range;
    tracker.updateMask();
}

function layoutShareBox() {
    const boxEl = document.getElementById('share-box');
    const b = shareState.box;
    if (!b) return;
    boxEl.style.left = b.x + 'px';
    boxEl.style.top = b.y + 'px';
    boxEl.style.width = b.w + 'px';
    boxEl.style.height = b.h + 'px';
}

function clampShareBox() {
    const b = shareState.box;
    if (!b) return;
    const bar = document.getElementById('share-bar');
    const barTop = bar && shareState.open ? bar.getBoundingClientRect().top : window.innerHeight;
    b.w = Math.max(140, Math.min(b.w, window.innerWidth - 16));
    b.h = Math.max(100, Math.min(b.h, Math.max(100, barTop - 16)));
    b.x = Math.max(8, Math.min(b.x, window.innerWidth - b.w - 8));
    b.y = Math.max(8, Math.min(b.y, Math.max(8, barTop - b.h - 8)));
    layoutShareBox();
}

function openSharePhoto() {
    if (!tracker || !tracker.userId || recoveryPending) {
        if (window.openMapperAuth) window.openMapperAuth(false);
        return;
    }
    shareState.open = true;
    document.body.classList.add('share-mode');
    document.getElementById('share-photo').classList.remove('hidden');
    document.getElementById('share-status').textContent = '';
    if (!shareState.box) {
        // leave the zoom rail on the right clear of the box
        const w = Math.min(window.innerWidth * 0.8, 540, window.innerWidth - 104);
        const h = Math.min(window.innerHeight * 0.46, w * 1.05);
        shareState.box = { x: Math.max(12, (window.innerWidth - 56 - w) / 2),
            y: Math.max(16, window.innerHeight * 0.1), w, h };
    }
    clampShareBox();
    applyShareDateFilter();
}

function closeSharePhoto() {
    if (!shareState.open) return;
    shareState.open = false;
    document.body.classList.remove('share-mode');
    document.getElementById('share-photo').classList.add('hidden');
    document.getElementById('share-preview').classList.add('hidden');
    if (shareState.previewUrl) URL.revokeObjectURL(shareState.previewUrl);
    shareState.previewUrl = null;
    shareState.blob = null;
    shareState.file = null;
    if (tracker) {
        tracker._dateFilter = null;
        tracker.updateMask();
    }
}

document.getElementById('share-map-btn').addEventListener('click', openSharePhoto);
document.getElementById('share-cancel').addEventListener('click', closeSharePhoto);
window.addEventListener('resize', () => { if (shareState.open) clampShareBox(); });

// drag to move, corner handles to resize; the map behind the box still
// pans/zooms because the overlay itself ignores pointer events
(function initShareBoxDrag() {
    const boxEl = document.getElementById('share-box');
    let drag = null;
    boxEl.addEventListener('pointerdown', (e) => {
        if (!shareState.box) return;
        const corner = e.target.dataset ? e.target.dataset.corner : null;
        drag = { corner, startX: e.clientX, startY: e.clientY, box: { ...shareState.box } };
        boxEl.setPointerCapture(e.pointerId);
        e.preventDefault();
    });
    boxEl.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        const b = { ...drag.box };
        if (!drag.corner) {
            b.x += dx; b.y += dy;
        } else {
            if (drag.corner.includes('e')) b.w += dx;
            if (drag.corner.includes('s')) b.h += dy;
            if (drag.corner.includes('w')) { b.x += dx; b.w -= dx; }
            if (drag.corner.includes('n')) { b.y += dy; b.h -= dy; }
            if (b.w < 140) { if (drag.corner.includes('w')) b.x -= 140 - b.w; b.w = 140; }
            if (b.h < 100) { if (drag.corner.includes('n')) b.y -= 100 - b.h; b.h = 100; }
        }
        shareState.box = b;
        clampShareBox();
    });
    const end = () => { drag = null; };
    boxEl.addEventListener('pointerup', end);
    boxEl.addEventListener('pointercancel', end);
    boxEl.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 0 : 12;
        const grow = e.shiftKey ? 12 : 0;
        const b = shareState.box;
        if (!b) return;
        if (e.key === 'ArrowLeft') { b.x -= step; b.w -= grow; }
        else if (e.key === 'ArrowRight') { b.x += step; b.w += grow; }
        else if (e.key === 'ArrowUp') { b.y -= step; b.h -= grow; }
        else if (e.key === 'ArrowDown') { b.y += step; b.h += grow; }
        else return;
        e.preventDefault();
        clampShareBox();
    });
})();

document.querySelectorAll('.share-preset').forEach(btn => {
    btn.addEventListener('click', () => {
        shareState.preset = btn.dataset.preset;
        document.querySelectorAll('.share-preset').forEach(b =>
            b.classList.toggle('active', b === btn));
        document.getElementById('share-dates').classList.toggle(
            'hidden', shareState.preset !== 'custom');
        if (shareState.preset === 'custom') {
            const from = document.getElementById('share-from');
            const to = document.getElementById('share-to');
            if (!from.value || !to.value) {
                const iso = d => d.toISOString().slice(0, 10);
                if (!to.value) to.value = iso(new Date());
                if (!from.value) from.value = iso(new Date(Date.now() - 30 * 86400000));
            }
            clampShareBox();
        }
        applyShareDateFilter();
    });
});
['share-from', 'share-to'].forEach(id =>
    document.getElementById(id).addEventListener('change', applyShareDateFilter));

function inviteText(code) {
    const username = currentProfile && currentProfile.username;
    const who = username ? ` as @${username}` : '';
    const url = /^https?:$/.test(window.location.protocol)
        ? ` ${window.location.origin}${window.location.pathname}`
            + (code ? `?invite=${encodeURIComponent(code)}` : '') : '';
    const codeText = code ? ` Invite code: ${code}.` : '';
    return `I'm on Mapper${who} — create an account and friend me to see where we've been!${codeText}${url}`;
}

// Returns the names of any perks this invite just unlocked ([] when
// the share was cancelled / failed). Callers in the skin picker and
// games panel surface that; the share bar keeps its own status text.
async function shareThroughMessages(statusEl, viaSms = false) {
    // Every invite/share creates a real invites row (queued offline);
    // the code in the text is what redeem_invite() claims. Unlocks
    // land when someone accepts, not when the invite is sent — the
    // returned names are only the offline-proxy fallback's.
    const invite = await createInvite().catch(() => null);
    const text = inviteText(invite && invite.code);
    if (viaSms) {
        // "Share through messages" opens Messages itself (sms:),
        // not the generic share sheet. Invite code/link ride along.
        const newly = recordInviteAction();
        if (invite && statusEl) statusEl.textContent = `Invite code ${invite.code}`;
        const a = document.createElement('a');
        a.href = `sms:?&body=${encodeURIComponent(text)}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return newly;
    }
    if (navigator.share) {
        try {
            await navigator.share({ title: 'Mapper', text });
            const newly = recordInviteAction();
            if (invite && statusEl && !newly.length) {
                statusEl.textContent = `Invite code ${invite.code}`;
            }
            return newly;
        } catch (e) { if (e && e.name === 'AbortError') return []; }
    }
    try {
        await navigator.clipboard.writeText(text);
        statusEl.textContent = 'Message copied';
        return recordInviteAction();
    } catch (e) {
        statusEl.textContent = text;
        return [];
    }
}
document.getElementById('share-messages').addEventListener('click', () =>
    shareThroughMessages(document.getElementById('share-status'), true));
document.getElementById('share-preview-messages').addEventListener('click', () =>
    shareThroughMessages(document.getElementById('share-preview-status'), true));

// Render the boxed area: CORS tiles (OpenTopoMap sends ACAO: *) under
// the same fog + coloured circles as the live map, date-filtered. If
// tiles fail or taint the canvas, fall back to fog/circles on a paper
// background so a photo always comes out.
async function renderSharePhoto(withTiles = true) {
    const map = tracker.map;
    const { x, y, w, h } = shareState.box;
    const zoom = Math.round(map.getZoom());
    const nw = map.containerPointToLatLng(L.point(x, y));
    const se = map.containerPointToLatLng(L.point(x + w, y + h));
    const pNW = map.project(nw, zoom);
    const pSE = map.project(se, zoom);
    const outScale = Math.max(1, Math.min(3, 1200 / Math.max(w, h)));
    const W = Math.round(w * outScale);
    const H = Math.round(h * outScale);
    const k = W / (pSE.x - pNW.x); // output px per map px at this zoom

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    // paper-map base (also the no-tiles fallback ground)
    ctx.fillStyle = '#efe8d4';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120, 110, 80, 0.18)';
    ctx.lineWidth = 1;
    const grid = 64 * outScale;
    ctx.beginPath();
    for (let gx = grid; gx < W; gx += grid) { ctx.moveTo(gx, 0); ctx.lineTo(gx, H); }
    for (let gy = grid; gy < H; gy += grid) { ctx.moveTo(0, gy); ctx.lineTo(W, gy); }
    ctx.stroke();

    let tilesDrawn = 0;
    if (withTiles) {
        const n = Math.pow(2, zoom);
        const tx0 = Math.floor(pNW.x / 256), tx1 = Math.floor((pSE.x - 1) / 256);
        const ty0 = Math.max(0, Math.floor(pNW.y / 256));
        const ty1 = Math.min(n - 1, Math.floor((pSE.y - 1) / 256));
        const jobs = [];
        for (let tx = tx0; tx <= tx1; tx++) {
            for (let ty = ty0; ty <= ty1; ty++) {
                const wrapped = ((tx % n) + n) % n;
                const sub = 'abc'[Math.abs(tx + ty) % 3];
                const url = `https://${sub}.tile.opentopomap.org/${zoom}/${wrapped}/${ty}.png`;
                jobs.push(new Promise(resolve => {
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    const timer = setTimeout(() => resolve(null), 8000);
                    img.onload = () => { clearTimeout(timer); resolve({ img, tx, ty }); };
                    img.onerror = () => { clearTimeout(timer); resolve(null); };
                    img.src = url;
                }));
            }
        }
        for (const tile of await Promise.all(jobs)) {
            if (!tile) continue;
            ctx.drawImage(tile.img,
                (tile.tx * 256 - pNW.x) * k, (tile.ty * 256 - pNW.y) * k,
                256 * k + 1, 256 * k + 1);
            tilesDrawn++;
        }
    }

    // fog + circles, date-filtered, decimated like the live mask
    const range = shareDateRange();
    const center = map.getCenter();
    const pixelRadius = Math.max(1, Math.abs(
        map.latLngToContainerPoint(L.latLng(center.lat + 500 / 111320, center.lng)).y -
        map.latLngToContainerPoint(center).y)) * k;
    const cell = Math.min(40, Math.max(2, pixelRadius * 0.7));
    const scale0 = Math.pow(2, zoom);
    const fog = document.createElement('canvas');
    fog.width = W; fog.height = H;
    const fctx = fog.getContext('2d');
    fctx.fillStyle = 'rgba(13, 38, 26, 0.43)';
    fctx.fillRect(0, 0, W, H);

    const hexToRgb = (hex) => {
        const m = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#ffffff';
        return [parseInt(m.slice(1, 3), 16), parseInt(m.slice(3, 5), 16), parseInt(m.slice(5, 7), 16)];
    };
    const people = sharePeople().map(person => {
        const pts = [];
        const seen = new Set();
        for (const loc of person.locations) {
            if (shareState.preset !== 'all') {
                const t = loc.ts ? Date.parse(loc.ts) : NaN;
                if (!(t >= range.from && t <= range.to)) continue;
            }
            tracker.projected0(loc);
            const px = (loc._px0 * scale0 - pNW.x) * k;
            if (px < -pixelRadius || px > W + pixelRadius) continue;
            const py = (loc._py0 * scale0 - pNW.y) * k;
            if (py < -pixelRadius || py > H + pixelRadius) continue;
            const key = Math.floor(px / cell) * 100000 + Math.floor(py / cell);
            if (seen.has(key)) continue;
            seen.add(key);
            pts.push(px, py);
        }
        return { color: person.color, alpha: person.alpha, pts };
    });
    const drawPts = (c, pts, radius = pixelRadius) => {
        c.beginPath();
        for (let i = 0; i < pts.length; i += 2) {
            c.moveTo(pts[i] + radius, pts[i + 1]);
            c.arc(pts[i], pts[i + 1], radius, 0, Math.PI * 2);
        }
        c.fill();
    };
    const drawHeatPts = (c, pts) => {
        for (let i = 0; i < pts.length; i += 2) {
            c.beginPath();
            c.arc(pts[i], pts[i + 1], pixelRadius, 0, Math.PI * 2);
            c.fill();
        }
    };
    fctx.globalCompositeOperation = 'destination-out';
    fctx.fillStyle = 'rgba(0, 0, 0, 1)';
    for (const person of people) drawPts(fctx, person.pts);
    // flat colour tint per person (no double-darkening on overlap)
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    const tctx = tmp.getContext('2d');
    for (const person of people) {
        if (!person.pts.length) continue;
        const [r, g, b] = hexToRgb(person.color);
        if (isDarkColor(person.color)) {
            // light halo so a black path reads on the fog/photo
            tctx.globalCompositeOperation = 'source-over';
            tctx.clearRect(0, 0, W, H);
            tctx.fillStyle = 'rgba(0,0,0,1)';
            drawPts(tctx, person.pts,
                pixelRadius + Math.max(2, pixelRadius * 0.09));
            tctx.globalCompositeOperation = 'source-in';
            tctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
            tctx.fillRect(0, 0, W, H);
            fctx.globalCompositeOperation = 'source-over';
            fctx.drawImage(tmp, 0, 0);
        }
        if (tracker.heatmapEnabled) {
            fctx.globalCompositeOperation = 'source-over';
            fctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${person.alpha !== undefined ? person.alpha : isDarkColor(person.color) ? 0.42 : 0.2})`;
            drawHeatPts(fctx, person.pts);
        } else {
            tctx.globalCompositeOperation = 'source-over';
            tctx.clearRect(0, 0, W, H);
            tctx.fillStyle = 'rgba(0,0,0,1)';
            drawPts(tctx, person.pts);
            tctx.globalCompositeOperation = 'source-in';
            tctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${person.alpha !== undefined ? person.alpha : isDarkColor(person.color) ? 0.72 : 0.3})`;
            tctx.fillRect(0, 0, W, H);
            fctx.globalCompositeOperation = 'source-over';
            fctx.drawImage(tmp, 0, 0);
        }
    }
    ctx.drawImage(fog, 0, 0);

    if (includePrivacyBubblesInShare() && tracker.privacyBubbles) {
        ctx.save();
        ctx.strokeStyle = '#bc3229';
        ctx.fillStyle = 'rgba(188, 50, 41, 0.12)';
        ctx.lineWidth = Math.max(1.5, 2 * outScale);
        ctx.setLineDash([6 * outScale, 6 * outScale]);
        for (const bubble of tracker.privacyBubbles) {
            const bp = map.project(L.latLng(bubble.lat, bubble.lng), zoom);
            const bx = (bp.x - pNW.x) * k, by = (bp.y - pNW.y) * k;
            const br = pixelRadius * (bubble.radius / 500);
            if (bx < -br || bx > W + br || by < -br || by > H + br) continue;
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }

    // caption + attribution
    const username = currentProfile && currentProfile.username;
    const caption = `Mapper${username ? ' · @' + username : ''}` +
        (range.label ? ` · ${range.label}` : '');
    const pad = Math.round(12 * outScale);
    let capSize = Math.round(15 * outScale);
    ctx.font = `650 ${capSize}px Inter, system-ui, sans-serif`;
    while (ctx.measureText(caption).width > W - pad * 4 && capSize > 10) {
        capSize -= 2;
        ctx.font = `650 ${capSize}px Inter, system-ui, sans-serif`;
    }
    const tw = ctx.measureText(caption).width;
    const pillH = Math.round(30 * outScale);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(pad, pad, tw + pad * 1.6, pillH, pillH / 2);
    else ctx.rect(pad, pad, tw + pad * 1.6, pillH);
    ctx.fill();
    ctx.fillStyle = '#12291c';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, pad * 1.8, pad + pillH / 2 + 1);
    if (tilesDrawn > 0) {
        const attr = '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)';
        let attrSize = Math.round(10 * outScale);
        ctx.font = `${attrSize}px Inter, system-ui, sans-serif`;
        while (ctx.measureText(attr).width > W - pad * 2 && attrSize > 8) {
            attrSize -= 1;
            ctx.font = `${attrSize}px Inter, system-ui, sans-serif`;
        }
        const aw = ctx.measureText(attr).width;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.fillRect(W - aw - pad, H - Math.round(18 * outScale), aw + pad * 0.8, Math.round(18 * outScale));
        ctx.fillStyle = '#33503f';
        ctx.fillText(attr, W - aw - pad * 0.6, H - Math.round(9 * outScale));
    }

    const blob = await new Promise((resolve, reject) => {
        try { canvas.toBlob(b => b ? resolve(b) : reject(new Error('empty')), 'image/png'); }
        catch (e) { reject(e); }
    });
    return blob;
}

document.getElementById('share-create').addEventListener('click', async () => {
    const btn = document.getElementById('share-create');
    const status = document.getElementById('share-status');
    btn.disabled = true;
    btn.textContent = 'Creating…';
    status.textContent = '';
    try {
        let blob;
        try {
            blob = await renderSharePhoto(true);
        } catch (e) {
            blob = await renderSharePhoto(false); // tainted/failed tiles: paper ground
        }
        shareState.blob = blob;
        shareState.file = new File([blob], 'mapper-photo.png', { type: 'image/png' });
        if (shareState.previewUrl) URL.revokeObjectURL(shareState.previewUrl);
        shareState.previewUrl = URL.createObjectURL(blob);
        document.getElementById('share-preview-img').src = shareState.previewUrl;
        document.getElementById('share-preview-status').textContent = '';
        document.getElementById('share-preview').classList.remove('hidden');
    } catch (e) {
        status.textContent = 'Could not create photo';
    } finally {
        btn.disabled = false;
        btn.textContent = 'Create photo';
    }
});

document.getElementById('share-preview-close').addEventListener('click', () => {
    document.getElementById('share-preview').classList.add('hidden');
});

function saveShareImage() {
    if (!shareState.blob) return;
    const url = URL.createObjectURL(shareState.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mapper-photo.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    document.getElementById('share-preview-status').textContent = 'Saved';
}
document.getElementById('share-save').addEventListener('click', saveShareImage);

document.getElementById('share-send').addEventListener('click', async () => {
    if (!shareState.file) return;
    const probe = { files: [shareState.file], title: 'My Mapper map', text: inviteText() };
    if (navigator.canShare && navigator.canShare(probe)) {
        const invite = await createInvite().catch(() => null);
        const data = { ...probe, text: inviteText(invite && invite.code) };
        try { await navigator.share(data); recordInviteAction(); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
    }
    saveShareImage();
});

// Escape closes whichever modal is open
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('confirm-dialog').classList.contains('hidden')) {
        settleConfirm(false);
        return;
    }
    hideMapPlaceMenu();
    closeDotCard();
    closeNoteEditor();
    closeNoteView();
    closeFeedSharePreview();
    closePlacesPanel();
    hideFriendToast();
    if (tracker) tracker.setPlaceMode(null);
    if (tracker && tracker.editingBubble) {
        tracker.cancelBubbleEdit();
        window.openMapperProfile();
        return;
    }
    ['profile-modal', 'add-friend-modal'].forEach(id => {
        document.getElementById(id).style.display = 'none';
    });
    if (!document.getElementById('share-preview').classList.contains('hidden')) {
        document.getElementById('share-preview').classList.add('hidden');
        return;
    }
    if (shareState.open) { closeSharePhoto(); return; }
    const authScreen = document.getElementById('auth-screen');
    if (authScreen.style.display !== 'none' && getComputedStyle(authScreen).display !== 'none') {
        if (isRecovery && window.cancelMapperRecovery) window.cancelMapperRecovery();
        else if (window.showMapperGuestMap) window.showMapperGuestMap();
    }
});

// press Enter to submit forms
['auth-email', 'auth-password', 'auth-username'].forEach(id => {
    document.getElementById(id).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('auth-submit').click();
    });
});
document.getElementById('friend-username').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('send-friend-request').click();
});

// ---- notes, feed, messages -------------------------------------------
// Cached per user in localStorage and synced to the schema-v2 tables
// (notes / feed_posts / messages / dot_reactions) by the sync layer
// below; the cache is the offline fallback.
function localUserId() {
    return (currentProfile && currentProfile.id) || (tracker && tracker.userId) || null;
}
function localKey(kind) {
    const id = localUserId();
    return id ? `mapper-${kind}:${id}` : null;
}
function loadLocal(kind, fallback) {
    const key = localKey(kind);
    if (!key) return fallback;
    try {
        const raw = JSON.parse(localStorage.getItem(key) || 'null');
        return raw === null || raw === undefined ? fallback : raw;
    } catch (e) { return fallback; }
}
function saveLocal(kind, value) {
    const key = localKey(kind);
    if (!key) return false;
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; } // quota / storage unavailable
}
function localId() {
    return crypto.randomUUID ? crypto.randomUUID()
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
}
function loadNotes() {
    const list = loadLocal('notes', []);
    return (Array.isArray(list) ? list : [])
        .filter(n => n && n.id && Number.isFinite(n.lat) && Number.isFinite(n.lng));
}
function loadFeedPosts() {
    const list = loadLocal('feed', []);
    return (Array.isArray(list) ? list : []).filter(post => post && post.id);
}
function loadMessages() {
    const all = loadLocal('messages', {});
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
}
function nearestNote(lat, lng, maxMeters) {
    let best = null, bestDist = maxMeters;
    for (const note of loadNotes()) {
        const d = MapTracker.distanceMeters(lat, lng, note.lat, note.lng);
        if (d <= bestDist) { bestDist = d; best = note; }
    }
    return best;
}


// ---- schema-v2 sync: notes / feed / messages / dot reactions /
// ---- sharing settings / saved places / privacy bubbles -------------
// Supabase is the source of truth once signed in; localStorage stays as
// the on-device cache and offline fallback. Local changes apply to the
// cache first, then queue in mapper-sync-queue:<uid> and push; the
// queue retries on sign-in load and on 'online'. Legacy local-only
// data uploads once per user: mapper-schema2-migrated:<uid> tracks the
// ids already pushed, and every push is an upsert or ignore-duplicates
// insert keyed by the local UUID, so a partial failure resumes without
// duplicating. Media blobs go to the private note-media / feed-media
// buckets at <user_id>/<id>-<ts>.<ext> and display via signed URLs
// (the signed URL is cached in media.dataUrl; it is refreshed on every
// remote load, and a still-valid local data URL is kept when present).
let _syncInitFor = null;
let _syncInFlight = null;
let _syncFlushInFlight = null;
let _syncLastFetchAt = 0;

function isUuid(v) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || '');
}
function syncMe() { return (currentProfile && currentProfile.id) || null; }
function setSyncStatus(text) {
    document.querySelectorAll('.sync-status').forEach(el => {
        el.textContent = text || '';
        el.classList.toggle('hidden', !text);
    });
}
function loadSyncQueue() {
    const q = loadLocal('sync-queue', []);
    return Array.isArray(q) ? q : [];
}
function saveSyncQueue(q) { saveLocal('sync-queue', q); updateSyncStatus(); }
function loadMigrated() {
    const raw = loadLocal('schema2-migrated', null);
    const m = (raw && typeof raw === 'object') ? raw : {};
    return {
        notes: Array.isArray(m.notes) ? m.notes : [],
        feed: Array.isArray(m.feed) ? m.feed : [],
        messages: Array.isArray(m.messages) ? m.messages : [],
        interactions: !!m.interactions,
        reactions: !!m.reactions,
        done: !!m.done,
        // chunk 2 (sharing / saved places / privacy bubbles) migrates
        // separately: chunk 1's done is already true for existing users
        sharing: Array.isArray(m.sharing) ? m.sharing : [],
        places: Array.isArray(m.places) ? m.places : [],
        bubbles: Array.isArray(m.bubbles) ? m.bubbles : [],
        done2: !!m.done2,
        // chunk 3 (invites/skins/games) migrates separately again
        games: Array.isArray(m.games) ? m.games : [],
        done3: !!m.done3,
    };
}
function saveMigrated(m) { saveLocal('schema2-migrated', m); }
function markMigrated(kind, id) {
    const m = loadMigrated();
    if (Array.isArray(m[kind]) && id && !m[kind].includes(id)) {
        m[kind].push(id);
        saveMigrated(m);
    }
}
function loadLastRemote() {
    const raw = loadLocal('schema2-remote', null);
    const m = (raw && typeof raw === 'object') ? raw : {};
    return {
        notes: Array.isArray(m.notes) ? m.notes : [],
        feed: Array.isArray(m.feed) ? m.feed : [],
        messages: Array.isArray(m.messages) ? m.messages : [],
        places: Array.isArray(m.places) ? m.places : [],
        bubbles: Array.isArray(m.bubbles) ? m.bubbles : [],
        sharing: Array.isArray(m.sharing) ? m.sharing : [],
    };
}
function updateSyncStatus() {
    if (!syncMe()) { setSyncStatus(''); return; }
    const pending = loadSyncQueue().length;
    const mig = loadMigrated();
    setSyncStatus(pending || !mig.done || !mig.done2 || !mig.done3 ? 'Sync pending' : '');
}
function syncError(error) {
    const e = new Error((error && error.message) || 'Sync failed');
    e.code = error && error.code;
    e.status = error && error.status;
    return e;
}
function checkSync(res) {
    if (res && res.error) throw syncError(res.error);
    return res ? res.data : null;
}
// Errors that will never succeed on retry (RLS, FK to a deleted row,
// check constraint, malformed uuid): drop the op instead of blocking
// the queue forever. Everything else (network, 5xx) stays queued.
function isPermanentSyncError(e) {
    return ['42501', '23503', '23514', '23502', '22P02'].includes(e && e.code);
}

function enqueueSync(op) {
    if (!syncMe()) return;
    let q = loadSyncQueue();
    const key = op.type === 'note-upsert' ? `note:${op.note.id}`
        : op.type === 'feed-upsert' ? `feed:${op.post.id}`
        : op.type === 'feed-like' ? `like:${op.postId}`
        : op.type === 'mark-read' ? `read:${op.friendId}`
        : op.type === 'sharing-upsert' ? `sharing:${op.friendId}`
        : op.type === 'place-add' ? `place:${op.place.id}`
        : op.type === 'bubble-upsert' ? `bubble:${op.bubble.id}`
        : op.type === 'skin-update' ? 'skin'
        : op.type === 'invite-create' ? `invite:${op.invite.id}` : null;
    if (key) q = q.filter(o => o._key !== key);
    if (op.type === 'note-delete') {
        q = q.filter(o => !(o.type === 'note-upsert' && o.note.id === op.noteId));
    }
    if (op.type === 'place-delete') {
        q = q.filter(o => !(o.type === 'place-add' && o.place.id === op.placeId));
    }
    if (op.type === 'bubble-delete') {
        q = q.filter(o => !(o.type === 'bubble-upsert' && o.bubble.id === op.bubbleId));
    }
    if (op.type === 'feed-delete') {
        q = q.filter(o => !(o.type === 'feed-upsert' && o.post.id === op.postId)
            && !(o.type === 'feed-like' && o.postId === op.postId));
    }
    q.push({ ...op, _key: key || undefined, id: localId(),
        createdAt: new Date().toISOString() });
    saveSyncQueue(q);
    flushSyncQueue();
}

async function flushSyncQueue() {
    if (!syncMe()) return false;
    if (_syncFlushInFlight) return _syncFlushInFlight;
    const me = syncMe();
    _syncFlushInFlight = (async () => {
        let ok = true;
        for (;;) {
            if (syncMe() !== me) break;
            const q = loadSyncQueue();
            if (!q.length) break;
            const op = q[0];
            try {
                await pushSyncOp(op);
            } catch (e) {
                if (isPermanentSyncError(e)) {
                    console.warn('Dropping sync op', op.type, e.message);
                } else { ok = false; break; }
            }
            saveSyncQueue(loadSyncQueue().filter(o => o.id !== op.id));
        }
        updateSyncStatus();
        return ok && loadSyncQueue().length === 0;
    })();
    try { return await _syncFlushInFlight; }
    finally { _syncFlushInFlight = null; }
}

async function pushSyncOp(op) {
    switch (op.type) {
        case 'note-upsert': return pushNote(op.note);
        case 'note-delete': return pushNoteDelete(op.noteId);
        case 'feed-upsert': return pushFeedPost(op.post);
        case 'feed-delete': return pushFeedDelete(op.postId, op.storagePath);
        case 'feed-like': return pushFeedLike(op.postId, op.liked);
        case 'feed-comment': return pushFeedComment(op.postId, op.comment);
        case 'message-send': return pushMessage(op.friendId, op.message);
        case 'mark-read': return pushMarkRead(op.friendId);
        case 'dot-reaction': return pushDotReaction(op);
        case 'sharing-upsert': return pushSharing(op);
        case 'place-add': return pushPlace(op);
        case 'place-delete': return pushPlaceDelete(op.placeId);
        case 'bubble-upsert': return pushBubble(op.bubble);
        case 'bubble-delete': return pushBubbleDelete(op.bubbleId);
        case 'skin-update': return pushSkin(op.skin);
        case 'invite-create': return pushInvite(op.invite);
        case 'game-session': return pushGameSession(op.session);
        case 'game-participant': return pushGameParticipant(op);
        case 'game-participant-delete': return pushGameParticipantDelete(op.sessionId);
        case 'game-capture': return pushGameCapture(op.capture);
        default: return null;
    }
}

// ---- media blobs ------------------------------------------------------
function extForMime(mime, kind) {
    const map = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif',
        'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
        'video/webm': 'webm' };
    return map[mime] || (kind === 'video' ? 'mp4' : 'jpg');
}
async function uploadSyncMedia(bucket, prefix, media) {
    const me = syncMe();
    if (!media) return null;
    if (media.storagePath && media.storagePath.startsWith(me + '/')
        && (!media.storageBucket || media.storageBucket === bucket)) {
        return { storagePath: media.storagePath, mime: media.mime || null,
            size: media.size || null };
    }
    if (!media.dataUrl) return null;
    // data URL for a fresh attach; a signed URL when copying a note's
    // media into the feed bucket after a remote load.
    const blob = await (await fetch(media.dataUrl)).blob();
    const mime = blob.type || (media.kind === 'video' ? 'video/mp4' : 'image/jpeg');
    const path = `${me}/${prefix}-${Date.now()}.${extForMime(mime, media.kind)}`;
    const { error } = await sb.storage.from(bucket)
        .upload(path, blob, { contentType: mime, upsert: false });
    if (error) throw syncError(error);
    return { storagePath: path, mime, size: blob.size };
}
async function removeSyncMedia(bucket, paths) {
    const list = [...new Set((paths || []).filter(Boolean))];
    if (!list.length) return;
    try { await sb.storage.from(bucket).remove(list); } catch (e) { /* best effort */ }
}
async function signedUrlMap(bucket, paths) {
    const list = [...new Set((paths || []).filter(Boolean))];
    const map = {};
    if (!list.length) return map;
    try {
        const { data, error } = await sb.storage.from(bucket)
            .createSignedUrls(list, 3600);
        if (!error && Array.isArray(data)) {
            for (const entry of data) {
                const url = entry && (entry.signedUrl || entry.signedURL);
                if (entry && entry.path && url) map[entry.path] = url;
            }
            if (Object.keys(map).length) return map;
        }
    } catch (e) { /* fall through to per-file */ }
    for (const path of list) {
        try {
            const { data, error } = await sb.storage.from(bucket)
                .createSignedUrl(path, 3600);
            const url = data && (data.signedUrl || data.signedURL);
            if (!error && url) map[path] = url;
        } catch (e) { /* leave unmapped */ }
    }
    return map;
}
function updateCachedMedia(kind, id, media) {
    if (kind === 'notes') {
        const notes = loadNotes();
        const note = notes.find(n => n.id === id);
        if (note) { note.media = media; saveLocal('notes', notes); }
    } else {
        const posts = loadFeedPosts();
        const post = posts.find(p => p.id === id);
        if (post) { post.media = media; saveLocal('feed', posts); }
    }
}
async function replaceJoinRows(table, fk, id, userIds) {
    checkSync(await sb.from(table).delete().eq(fk, id));
    for (const uid of [...new Set(userIds || [])].filter(isUuid)) {
        const { error } = await sb.from(table).insert({ [fk]: id, user_id: uid });
        // a tagged/visible profile that no longer exists must not block sync
        if (error && !['23503', '23505'].includes(error.code)) throw syncError(error);
    }
}

// ---- pushes -----------------------------------------------------------
async function pushNote(input) {
    const me = syncMe();
    const note = loadNotes().find(n => n.id === input.id) || input;
    if (note.userId && note.userId !== me) return; // friend note: read-only
    checkSync(await sb.from('notes').upsert({
        id: note.id, user_id: me, text: note.text || '',
        place_name: note.placeName || '', lat: note.lat, lng: note.lng,
        visibility: ['private', 'friends', 'select'].includes(note.visibility)
            ? note.visibility : 'private',
        created_at: note.createdAt || undefined,
        updated_at: note.updatedAt || undefined,
    }, { onConflict: 'id' }));
    await replaceJoinRows('note_tags', 'note_id', note.id,
        (note.tags || []).map(t => t.id));
    await replaceJoinRows('note_visible_to', 'note_id', note.id,
        note.visibility === 'select' ? (note.visibleTo || []) : []);
    const existing = checkSync(await sb.from('note_media')
        .select('*').eq('note_id', note.id)) || [];
    let keepPath = null;
    let mediaHandled = !note.media;
    if (note.media) {
        const up = await uploadSyncMedia('note-media', note.id, note.media);
        if (up) {
            mediaHandled = true;
            keepPath = up.storagePath;
            if (!existing.some(r => r.storage_path === keepPath)) {
                checkSync(await sb.from('note_media').insert({
                    note_id: note.id, user_id: me,
                    kind: note.media.kind === 'video' ? 'video' : 'image',
                    storage_path: keepPath, mime_type: up.mime,
                    size_bytes: up.size,
                }));
            }
            if (note.media.storagePath !== keepPath
                || note.media.storageBucket !== 'note-media') {
                updateCachedMedia('notes', note.id, { ...note.media,
                    storagePath: keepPath, storageBucket: 'note-media',
                    mime: up.mime, size: up.size });
            }
        }
    }
    if (mediaHandled) {
        const stale = (Array.isArray(existing) ? existing : [])
            .filter(r => r.storage_path !== keepPath);
        if (stale.length) {
            checkSync(await sb.from('note_media').delete()
                .eq('note_id', note.id).in('id', stale.map(r => r.id)));
            await removeSyncMedia('note-media', stale.map(r => r.storage_path));
        }
    }
    markMigrated('notes', note.id);
}

async function pushNoteDelete(noteId) {
    const me = syncMe();
    // feed_posts.note_id is ON DELETE SET NULL, so remove any linked
    // post first (the queue normally carries its own feed-delete too).
    const linked = checkSync(await sb.from('feed_posts')
        .select('id, storage_path').eq('note_id', noteId).eq('user_id', me)) || [];
    for (const post of Array.isArray(linked) ? linked : []) {
        await pushFeedDelete(post.id, post.storage_path);
    }
    const media = checkSync(await sb.from('note_media')
        .select('storage_path').eq('note_id', noteId)) || [];
    checkSync(await sb.from('notes').delete().eq('id', noteId).eq('user_id', me));
    await removeSyncMedia('note-media',
        (Array.isArray(media) ? media : []).map(r => r.storage_path));
}

async function pushFeedPost(input) {
    const me = syncMe();
    const post = loadFeedPosts().find(p => p.id === input.id) || input;
    if (post.author && post.author.id && post.author.id !== me) return;
    let noteId = post.noteId || null;
    if (noteId) {
        const note = loadNotes().find(n => n.id === noteId);
        if (note && (!note.userId || note.userId === me)) await pushNote(note);
        else if (!note) noteId = null;
    }
    const existing = checkSync(await sb.from('feed_posts')
        .select('storage_path').eq('id', post.id)) || [];
    const oldPath = Array.isArray(existing) && existing[0]
        ? existing[0].storage_path : null;
    let storagePath = null;
    let mediaKind = null;
    if (post.media) {
        const up = await uploadSyncMedia('feed-media', post.id, post.media);
        if (up) {
            storagePath = up.storagePath;
            mediaKind = post.media.kind === 'video' ? 'video' : 'image';
            if (post.media.storagePath !== storagePath
                || post.media.storageBucket !== 'feed-media') {
                updateCachedMedia('feed', post.id, { ...post.media,
                    storagePath, storageBucket: 'feed-media',
                    mime: up.mime, size: up.size });
            }
        }
    }
    checkSync(await sb.from('feed_posts').upsert({
        id: post.id, user_id: me, note_id: noteId,
        caption: post.caption || '', place_name: post.placeName || '',
        lat: Number.isFinite(post.lat) ? post.lat : null,
        lng: Number.isFinite(post.lng) ? post.lng : null,
        media_kind: mediaKind, storage_path: storagePath,
        created_at: post.createdAt || undefined,
        updated_at: post.updatedAt || undefined,
    }, { onConflict: 'id' }));
    await replaceJoinRows('feed_post_tags', 'post_id', post.id,
        (post.tags || []).map(t => t.id));
    if ((post.likes || []).includes(me)) await pushFeedLike(post.id, true);
    for (const comment of post.comments || []) {
        if (!comment.author || !comment.author.id || comment.author.id === me) {
            await pushFeedComment(post.id, comment);
        }
    }
    if (oldPath && oldPath !== storagePath) {
        await removeSyncMedia('feed-media', [oldPath]);
    }
    markMigrated('feed', post.id);
}

async function pushFeedDelete(postId, storagePath) {
    const me = syncMe();
    let path = storagePath || null;
    if (!path) {
        const rows = checkSync(await sb.from('feed_posts')
            .select('storage_path').eq('id', postId)) || [];
        path = Array.isArray(rows) && rows[0] ? rows[0].storage_path : null;
    }
    checkSync(await sb.from('feed_posts').delete()
        .eq('id', postId).eq('user_id', me));
    if (path) await removeSyncMedia('feed-media', [path]);
}

async function pushFeedLike(postId, liked) {
    const me = syncMe();
    if (liked) {
        const { error } = await sb.from('feed_likes')
            .upsert({ post_id: postId, user_id: me },
                { onConflict: 'post_id,user_id', ignoreDuplicates: true });
        if (error) throw syncError(error);
    } else {
        checkSync(await sb.from('feed_likes').delete()
            .eq('post_id', postId).eq('user_id', me));
    }
}

async function pushFeedComment(postId, comment) {
    const me = syncMe();
    if (!comment || !isUuid(comment.id)) return;
    const { error } = await sb.from('feed_comments').upsert({
        id: comment.id, post_id: postId, user_id: me,
        text: String(comment.text || '').slice(0, 2000),
        created_at: comment.createdAt || undefined,
    }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw syncError(error);
}

async function pushMessage(friendId, message) {
    const me = syncMe();
    if (!message || (message.from && message.from !== 'me')) return;
    const kind = message.kind === 'reaction' ? 'reaction' : 'text';
    const { error } = await sb.from('messages').upsert({
        id: message.id, sender_id: me, recipient_id: friendId, kind,
        body: kind === 'text' ? String(message.text || '').slice(0, 4000) : '',
        reaction: kind === 'reaction' ? message.reaction : null,
        lat: Number.isFinite(message.lat) ? message.lat : null,
        lng: Number.isFinite(message.lng) ? message.lng : null,
        dot_ts: message.ts || null,
        created_at: message.createdAt || undefined,
    }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw syncError(error);
    markMigrated('messages', message.id);
}

async function pushMarkRead(friendId) {
    const me = syncMe();
    checkSync(await sb.from('messages')
        .update({ read_at: new Date().toISOString() })
        .eq('recipient_id', me).eq('sender_id', friendId).is('read_at', null));
}

async function pushDotReaction(op) {
    const me = syncMe();
    if (op.active) {
        const { error } = await sb.from('dot_reactions').insert({
            user_id: me, friend_id: op.friendId, lat: op.lat, lng: op.lng,
            dot_ts: op.ts || null, reaction: op.reaction,
        });
        // unique index: already reacted to this dot with this reaction
        if (error && error.code !== '23505') throw syncError(error);
        if (op.message) await pushMessage(op.friendId, op.message);
    } else {
        let query = sb.from('dot_reactions').delete()
            .eq('user_id', me).eq('friend_id', op.friendId)
            .eq('lat', op.lat).eq('lng', op.lng).eq('reaction', op.reaction);
        query = op.ts ? query.eq('dot_ts', op.ts) : query.is('dot_ts', null);
        checkSync(await query);
        if (op.message && isUuid(op.message.id)) {
            checkSync(await sb.from('messages').delete()
                .eq('id', op.message.id).eq('sender_id', me));
        } else {
            let msgQuery = sb.from('messages').delete()
                .eq('sender_id', me).eq('recipient_id', op.friendId)
                .eq('kind', 'reaction').eq('reaction', op.reaction)
                .eq('lat', op.lat).eq('lng', op.lng);
            msgQuery = op.ts ? msgQuery.eq('dot_ts', op.ts)
                : msgQuery.is('dot_ts', null);
            checkSync(await msgQuery);
        }
    }
}

// ---- sharing / saved places / privacy bubbles pushes ------------------
function clampBubbleRadius(radius) {
    return Math.min(5000, Math.max(100, Math.round(Number(radius) || 500)));
}
function placeDedupeKey(kind, place) {
    return `${kind}|${Number(place.lat).toFixed(5)}|${Number(place.lng).toFixed(5)}`
        + `|${String(place.name || '').trim().toLowerCase()}`;
}
function bubbleDedupeKey(bubble) {
    return `${String(bubble.name || '').trim().toLowerCase()}`
        + `|${Number(bubble.lat).toFixed(5)}|${Number(bubble.lng).toFixed(5)}`
        + `|${clampBubbleRadius(bubble.radius)}`;
}
// Cache access by user id (the tracker's own load/save need its userId
// to be the signed-in user; sync merge/migration address the cache
// directly so a user switch mid-flight can't write the wrong cache).
function loadPlacesCache(uid) {
    const empty = { favourites: [], wantToGo: [] };
    try {
        const raw = JSON.parse(localStorage.getItem(`mapper-places:${uid}`) || 'null');
        if (!raw) return empty;
        const clean = (list) => (Array.isArray(list) ? list : [])
            .filter(pl => pl && Number.isFinite(pl.lat) && Number.isFinite(pl.lng))
            .map(pl => ({ id: String(pl.id || localId()),
                name: typeof pl.name === 'string' && pl.name ? pl.name.slice(0, 120)
                    : formatCoords(pl.lat, pl.lng),
                lat: pl.lat, lng: pl.lng }));
        return { favourites: clean(raw.favourites), wantToGo: clean(raw.wantToGo) };
    } catch (e) { return empty; }
}
function savePlacesCache(uid, places) {
    try { localStorage.setItem(`mapper-places:${uid}`, JSON.stringify(places)); }
    catch (e) { /* storage unavailable */ }
    if (tracker && tracker.userId === uid) tracker.renderPlaces();
}
function loadBubblesCache(uid) {
    try {
        const raw = JSON.parse(localStorage.getItem(`mapper-privacy-bubbles:${uid}`) || '[]');
        if (!Array.isArray(raw)) return [];
        return raw.filter(b => b && Number.isFinite(b.lat) && Number.isFinite(b.lng)
                && Number.isFinite(b.radius) && b.radius > 0)
            .map(b => ({ id: String(b.id || localId()),
                name: typeof b.name === 'string' ? b.name.slice(0, 40) : '',
                lat: b.lat, lng: b.lng, radius: clampBubbleRadius(b.radius),
                members: Array.isArray(b.members)
                    ? [...new Set(b.members.filter(m => typeof m === 'string'))]
                    : [] }));
    } catch (e) { return []; }
}
function saveBubblesCache(uid, bubbles) {
    try {
        localStorage.setItem(`mapper-privacy-bubbles:${uid}`, JSON.stringify(bubbles));
    } catch (e) { /* storage unavailable */ }
    if (tracker && tracker.userId === uid) {
        // enforcement reads tracker.privacyBubbles via loadPrivacyBubbles,
        // which caches per user — refresh both so remote bubbles apply
        // to foreground/background checks right away, offline included
        tracker.privacyBubbles = bubbles;
        tracker._bubblesLoadedFor = uid;
        tracker.renderPrivacyBubbles();
        tracker.renderPrivacyBubbleList();
    }
}

async function pushSharing(op) {
    const me = syncMe();
    const s = op.settings || {};
    const pick = (key) => typeof s[key] === 'boolean' ? s[key] : SHARING_DEFAULTS[key];
    checkSync(await sb.from('sharing_settings').upsert({
        user_id: me, friend_id: op.friendId,
        show_current_location: pick('currentLocation'),
        show_circles: pick('circles'),
        include_privacy_bubbles: pick('privacyBubbles'),
    }, { onConflict: 'user_id,friend_id' }));
    markMigrated('sharing', op.friendId);
}

async function pushPlace(op) {
    const me = syncMe();
    const place = op.place;
    checkSync(await sb.from('saved_places').upsert({
        id: place.id, user_id: me,
        kind: op.kind === 'want_to_go' ? 'want_to_go' : 'favourite',
        name: String(place.name || '').slice(0, 120),
        lat: place.lat, lng: place.lng,
    }, { onConflict: 'id' }));
    markMigrated('places', place.id);
}

async function pushPlaceDelete(placeId) {
    const me = syncMe();
    checkSync(await sb.from('saved_places').delete()
        .eq('id', placeId).eq('user_id', me));
}

// privacy_bubble_members (bubble_id, friend_id) is the live table;
// supabase/schema-v3-privacy.sql documents/enforces it. Code defensively: if the table/columns
// aren't there, members stay in the local cache (flagged so a later
// fetch doesn't overwrite them, and they upload once the table
// appears) instead of breaking bubble sync.
function isMissingTableError(e) {
    return ['PGRST205', '42P01', 'PGRST204', '42703'].includes(e && e.code)
        || /privacy_bubble_members/.test((e && e.message) || '')
            && /does not exist|not found|schema cache/i.test((e && e.message) || '');
}
async function replaceBubbleMembers(bubbleId, members) {
    try {
        checkSync(await sb.from('privacy_bubble_members').delete()
            .eq('bubble_id', bubbleId));
        for (const uid of [...new Set(members || [])].filter(isUuid)) {
            const { error } = await sb.from('privacy_bubble_members')
                .insert({ bubble_id: bubbleId, friend_id: uid });
            if (error && !['23503', '23505'].includes(error.code)) {
                throw syncError(error);
            }
        }
        saveLocal('bubble-members-local', false);
    } catch (e) {
        if (isMissingTableError(e)) {
            console.warn('privacy_bubble_members unavailable, members kept on this device', e);
            saveLocal('bubble-members-local', true);
            return;
        }
        throw e;
    }
}

async function pushBubble(bubble) {
    const me = syncMe();
    checkSync(await sb.from('privacy_bubbles').upsert({
        id: bubble.id, user_id: me,
        name: String(bubble.name || '').slice(0, 40),
        lat: bubble.lat, lng: bubble.lng,
        radius_m: clampBubbleRadius(bubble.radius),
    }, { onConflict: 'id' }));
    await replaceBubbleMembers(bubble.id, bubble.members);
    markMigrated('bubbles', bubble.id);
}

async function pushBubbleDelete(bubbleId) {
    const me = syncMe();
    checkSync(await sb.from('privacy_bubbles').delete()
        .eq('id', bubbleId).eq('user_id', me));
    try {
        await sb.from('privacy_bubble_members').delete()
            .eq('bubble_id', bubbleId);
    } catch (e) { /* cascade or missing table: nothing to clean */ }
}

// ---- legacy migration ---------------------------------------------------
// Local ids are UUIDs (crypto.randomUUID); anything else gets a fresh
// UUID everywhere it is referenced before uploading.
function ensureUuidIds() {
    const remap = new Map();
    const fix = (id) => {
        if (!id || isUuid(id)) return id;
        if (!remap.has(id)) remap.set(id, localId());
        return remap.get(id);
    };
    const notes = loadNotes();
    for (const note of notes) note.id = fix(note.id);
    saveLocal('notes', notes);
    const posts = loadFeedPosts();
    for (const post of posts) {
        post.id = fix(post.id);
        if (post.noteId) post.noteId = fix(post.noteId);
        for (const comment of post.comments || []) comment.id = fix(comment.id);
    }
    saveLocal('feed', posts);
    const all = loadMessages();
    for (const thread of Object.values(all)) {
        for (const message of thread || []) message.id = fix(message.id);
    }
    saveLocal('messages', all);
    if (remap.size) {
        let queueJson = JSON.stringify(loadSyncQueue());
        for (const [oldId, newId] of remap) {
            queueJson = queueJson.split(JSON.stringify(oldId))
                .join(JSON.stringify(newId));
        }
        saveSyncQueue(JSON.parse(queueJson));
    }
}

async function migrateLocalSync() {
    const me = syncMe();
    if (!me) return false;
    let mig = loadMigrated();
    if (mig.done) return true;
    ensureUuidIds();
    let ok = true;
    const attempt = async (fn, mark) => {
        try { await fn(); }
        catch (e) {
            if (isPermanentSyncError(e)) {
                console.warn('Migration skipping item', e.message);
                if (mark) mark();
            } else ok = false;
        }
    };
    for (const note of loadNotes()) {
        if ((note.userId && note.userId !== me) || mig.notes.includes(note.id)) continue;
        await attempt(() => pushNote(note), () => markMigrated('notes', note.id));
    }
    mig = loadMigrated();
    for (const post of loadFeedPosts()) {
        if ((post.author && post.author.id && post.author.id !== me)
            || mig.feed.includes(post.id)) continue;
        const linked = post.noteId
            ? loadNotes().find(n => n.id === post.noteId) : null;
        if (linked && (!linked.media || linked.visibility === 'private')) {
            // feed posts are friends-visible; a private (or media-less)
            // note no longer keeps a local-only feed card
            saveLocal('feed', loadFeedPosts().filter(p => p.id !== post.id));
            markMigrated('feed', post.id);
            continue;
        }
        await attempt(() => pushFeedPost(post), () => markMigrated('feed', post.id));
    }
    mig = loadMigrated();
    if (!mig.interactions) {
        // my likes/comments on friends' posts that only exist locally
        for (const post of loadFeedPosts()) {
            if (post.author && post.author.id && post.author.id !== me) {
                if ((post.likes || []).includes(me)) {
                    await attempt(() => pushFeedLike(post.id, true));
                }
                for (const comment of post.comments || []) {
                    if (!comment.author || !comment.author.id
                        || comment.author.id === me) {
                        await attempt(() => pushFeedComment(post.id, comment));
                    }
                }
            }
        }
        if (ok) { mig = loadMigrated(); mig.interactions = true; saveMigrated(mig); }
    }
    mig = loadMigrated();
    for (const [friendId, thread] of Object.entries(loadMessages())) {
        for (const message of thread || []) {
            if ((message.from && message.from !== 'me')
                || mig.messages.includes(message.id)) continue;
            if (message.kind === 'reaction') {
                await attempt(() => pushDotReaction({ friendId,
                    lat: message.lat, lng: message.lng, ts: message.ts || null,
                    reaction: message.reaction, active: true, message }),
                    () => markMigrated('messages', message.id));
            } else {
                await attempt(() => pushMessage(friendId, message),
                    () => markMigrated('messages', message.id));
            }
        }
    }
    mig = loadMigrated();
    if (!mig.reactions && tracker && tracker.userId === me) {
        // dot-reaction state that never made it into a thread message
        for (const [key, state] of Object.entries(tracker.loadDotReactions())) {
            const [friendId, coords, ts] = key.split('|');
            const [lat, lng] = (coords || '').split(',').map(Number);
            if (!isUuid(friendId) || !Number.isFinite(lat)) continue;
            const active = [];
            if (state && state.like) active.push('like');
            if (state && state.reaction) active.push(state.reaction);
            for (const reaction of active) {
                const thread = loadMessages()[friendId] || [];
                let message = thread.find(m => m.from === 'me'
                    && m.kind === 'reaction' && m.reaction === reaction
                    && Math.abs(m.lat - lat) < 1e-9
                    && Math.abs(m.lng - lng) < 1e-9
                    && (m.ts || null) === (ts || null));
                if (!message) {
                    message = { id: localId(), from: 'me', kind: 'reaction',
                        reaction, placeName: formatCoords(lat, lng),
                        lat, lng, ts: ts || null,
                        createdAt: new Date().toISOString() };
                    const all = loadMessages();
                    all[friendId] = [...(all[friendId] || []), message];
                    saveLocal('messages', all);
                }
                await attempt(() => pushDotReaction({ friendId, lat, lng,
                    ts: ts || null, reaction, active: true, message }));
            }
        }
        if (ok) { mig = loadMigrated(); mig.reactions = true; saveMigrated(mig); }
    }
    mig = loadMigrated();
    if (ok) { mig.done = true; saveMigrated(mig); }
    updateSyncStatus();
    return ok;
}

// Chunk 2 migration: legacy local sharing settings / saved places /
// privacy bubbles upload once per user (done2 + per-item marks in
// mapper-schema2-migrated:<uid>). Remote rows are fetched first so
// dedupe can adopt them: a sharing row already on the server wins
// over the local copy, places dedupe by kind + rounded coords +
// name, bubbles by id then name + rounded coords + radius. Local
// duplicates are dropped from the cache. Partial failure resumes
// from the marks without duplicating (pushes are upserts by id).
async function migrateLocalSync2() {
    const me = syncMe();
    if (!me || loadMigrated().done2) return true;
    let sharingRows, placeRows, bubbleRows;
    try {
        const [sharingRes, placesRes, bubblesRes] = await Promise.all([
            sb.from('sharing_settings').select('*').eq('user_id', me),
            sb.from('saved_places').select('*').eq('user_id', me),
            sb.from('privacy_bubbles').select('*').eq('user_id', me),
        ]);
        sharingRows = checkSync(sharingRes) || [];
        placeRows = checkSync(placesRes) || [];
        bubbleRows = checkSync(bubblesRes) || [];
    } catch (e) {
        console.warn('Sharing/places/bubbles migration deferred', e);
        updateSyncStatus();
        return false;
    }
    let ok = true;
    const attempt = async (fn, mark) => {
        try { await fn(); }
        catch (e) {
            if (isPermanentSyncError(e)) {
                console.warn('Migration skipping item', e.message);
                if (mark) mark();
            } else ok = false;
        }
    };

    const remoteSharingFriends = new Set(
        (Array.isArray(sharingRows) ? sharingRows : []).map(r => r.friend_id));
    for (const [friendId, settings] of Object.entries(loadSharingSettings())) {
        if (loadMigrated().sharing.includes(friendId)) continue;
        if (!isUuid(friendId) || remoteSharingFriends.has(friendId)) {
            markMigrated('sharing', friendId); // remote row wins / junk id
            continue;
        }
        await attempt(() => pushSharing({ friendId, settings }),
            () => markMigrated('sharing', friendId));
    }

    const remotePlaceByKey = new Map();
    for (const row of Array.isArray(placeRows) ? placeRows : []) {
        const key = placeDedupeKey(row.kind, row);
        if (!remotePlaceByKey.has(key)) remotePlaceByKey.set(key, row);
    }
    const localPlaces = loadPlacesCache(me);
    const keptPlaces = { favourites: [], wantToGo: [] };
    const seenPlaceKeys = new Set();
    for (const [localKind, dbKind] of [['favourites', 'favourite'], ['wantToGo', 'want_to_go']]) {
        for (const place of localPlaces[localKind]) {
            if (!isUuid(place.id)) place.id = localId();
            const key = placeDedupeKey(dbKind, place);
            if (seenPlaceKeys.has(key)) continue; // local duplicate
            seenPlaceKeys.add(key);
            const remote = remotePlaceByKey.get(key);
            if (remote && remote.id !== place.id) place.id = remote.id;
            keptPlaces[localKind].push(place);
            if (loadMigrated().places.includes(place.id)) continue;
            if (remote) { markMigrated('places', place.id); continue; }
            await attempt(() => pushPlace({ kind: dbKind, place }),
                () => markMigrated('places', place.id));
        }
    }
    if (JSON.stringify(keptPlaces) !== JSON.stringify(localPlaces)) {
        savePlacesCache(me, keptPlaces);
    }

    const remoteBubbleById = new Map();
    const remoteBubbleByKey = new Map();
    for (const row of Array.isArray(bubbleRows) ? bubbleRows : []) {
        remoteBubbleById.set(row.id, row);
        const key = bubbleDedupeKey({ name: row.name, lat: row.lat,
            lng: row.lng, radius: row.radius_m });
        if (!remoteBubbleByKey.has(key)) remoteBubbleByKey.set(key, row);
    }
    const localBubbles = loadBubblesCache(me);
    const keptBubbles = [];
    const seenBubbleKeys = new Set();
    for (const bubble of localBubbles) {
        if (!isUuid(bubble.id)) bubble.id = localId();
        const key = bubbleDedupeKey(bubble);
        if (seenBubbleKeys.has(key)) continue; // local duplicate
        seenBubbleKeys.add(key);
        const remote = remoteBubbleById.get(bubble.id)
            || remoteBubbleByKey.get(key);
        if (remote && remote.id !== bubble.id) bubble.id = remote.id;
        keptBubbles.push(bubble);
        if (loadMigrated().bubbles.includes(bubble.id)) continue;
        if (remote) {
            markMigrated('bubbles', bubble.id);
            if (Array.isArray(bubble.members) && bubble.members.length) {
                await attempt(() => replaceBubbleMembers(bubble.id, bubble.members));
            }
            continue;
        }
        await attempt(() => pushBubble(bubble),
            () => markMigrated('bubbles', bubble.id));
    }
    if (JSON.stringify(keptBubbles) !== JSON.stringify(localBubbles)) {
        saveBubblesCache(me, keptBubbles);
    }

    if (ok) { const mig = loadMigrated(); mig.done2 = true; saveMigrated(mig); }
    updateSyncStatus();
    return ok;
}

// ---- remote load + merge ------------------------------------------------
function profileShape(map, id) {
    const p = map[id];
    if (p) return { id, username: p.username || 'Friend',
        color: p.color || null, avatar_url: p.avatar_url || null,
        dot_skin: p.dot_skin || null };
    if (id === syncMe()) return myAuthor();
    return { id, username: 'Friend', color: null, avatar_url: null };
}

async function fetchRemoteSync() {
    const me = syncMe();
    if (!me) return false;
    const [notesRes, postsRes, messagesRes, reactionsRes,
        sharingRes, placesRes, bubblesRes] = await Promise.all([
        sb.from('notes').select('*').order('created_at', { ascending: false }).limit(500),
        sb.from('feed_posts').select('*').order('created_at', { ascending: false }).limit(200),
        sb.from('messages').select('*').order('created_at', { ascending: false }).limit(1000),
        sb.from('dot_reactions').select('*').order('created_at', { ascending: false }).limit(1000),
        // own rows (what I share) + rows where friend_id is me (what
        // friends share with me); RLS allows exactly those two sets
        sb.from('sharing_settings').select('*')
            .or(`user_id.eq.${me},friend_id.eq.${me}`),
        sb.from('saved_places').select('*').eq('user_id', me),
        sb.from('privacy_bubbles').select('*').eq('user_id', me),
    ]);
    const noteRows = checkSync(notesRes) || [];
    const postRows = checkSync(postsRes) || [];
    const messageRows = checkSync(messagesRes) || [];
    const reactionRows = checkSync(reactionsRes) || [];
    const sharingRows = checkSync(sharingRes) || [];
    const placeRows = checkSync(placesRes) || [];
    const bubbleRows = checkSync(bubblesRes) || [];
    const noteIds = (Array.isArray(noteRows) ? noteRows : []).map(n => n.id);
    const postIds = (Array.isArray(postRows) ? postRows : []).map(p => p.id);
    const empty = Promise.resolve({ data: [], error: null });
    const [noteTagsRes, noteVisibleRes, noteMediaRes,
        postTagsRes, commentsRes, likesRes] = await Promise.all([
        noteIds.length ? sb.from('note_tags').select('*').in('note_id', noteIds) : empty,
        noteIds.length ? sb.from('note_visible_to').select('*').in('note_id', noteIds) : empty,
        noteIds.length ? sb.from('note_media').select('*').in('note_id', noteIds) : empty,
        postIds.length ? sb.from('feed_post_tags').select('*').in('post_id', postIds) : empty,
        postIds.length ? sb.from('feed_comments').select('*').in('post_id', postIds)
            .order('created_at', { ascending: true }) : empty,
        postIds.length ? sb.from('feed_likes').select('*').in('post_id', postIds) : empty,
    ]);
    const noteTags = checkSync(noteTagsRes) || [];
    const noteVisible = checkSync(noteVisibleRes) || [];
    const noteMedia = checkSync(noteMediaRes) || [];
    const postTags = checkSync(postTagsRes) || [];
    const commentRows = checkSync(commentsRes) || [];
    const likeRows = checkSync(likesRes) || [];

    const profileIds = new Set([me]);
    const collect = (rows, fields) => {
        for (const row of Array.isArray(rows) ? rows : []) {
            for (const f of fields) if (row[f]) profileIds.add(row[f]);
        }
    };
    collect(noteRows, ['user_id']); collect(noteTags, ['user_id']);
    collect(noteVisible, ['user_id']); collect(postRows, ['user_id']);
    collect(postTags, ['user_id']); collect(commentRows, ['user_id']);
    collect(messageRows, ['sender_id', 'recipient_id']);
    collect(reactionRows, ['user_id', 'friend_id']);
    const profiles = {};
    let profileRows;
    try {
        profileRows = checkSync(await sb.from('profiles')
            .select('id, username, color, avatar_url, dot_skin')
            .in('id', [...profileIds])) || [];
    } catch (e) {
        if (!isMissingTableError(e)) throw e;
        profileRows = checkSync(await sb.from('profiles')
            .select('id, username, color, avatar_url')
            .in('id', [...profileIds])) || [];
    }
    for (const p of Array.isArray(profileRows) ? profileRows : []) {
        if (p && p.id) profiles[p.id] = p;
    }
    for (const friend of await getFriends()) {
        if (!profiles[friend.id]) profiles[friend.id] = friend;
    }

    const noteSigned = await signedUrlMap('note-media',
        (Array.isArray(noteMedia) ? noteMedia : []).map(r => r.storage_path));
    const feedSigned = await signedUrlMap('feed-media',
        (Array.isArray(postRows) ? postRows : []).map(r => r.storage_path));

    const localNotes = loadNotes();
    const localPosts = loadFeedPosts();
    const localMessages = loadMessages();
    const queue = loadSyncQueue();
    const pendingNoteUpserts = new Set(queue.filter(o => o.type === 'note-upsert')
        .map(o => o.note.id));
    const pendingNoteDeletes = new Set(queue.filter(o => o.type === 'note-delete')
        .map(o => o.noteId));
    const pendingFeedUpserts = new Set(queue.filter(o => o.type === 'feed-upsert')
        .map(o => o.post.id));
    const pendingFeedDeletes = new Set(queue.filter(o => o.type === 'feed-delete')
        .map(o => o.postId));
    const pendingLikes = new Set(queue.filter(o => o.type === 'feed-like')
        .map(o => o.postId));
    const pendingComments = new Set(queue.filter(o => o.type === 'feed-comment')
        .map(o => o.comment.id));
    const pendingMessages = new Set();
    const suppressedMessages = new Set();
    for (const op of queue) {
        if (op.type === 'message-send' && op.message) pendingMessages.add(op.message.id);
        if (op.type === 'dot-reaction' && op.message) {
            (op.active ? pendingMessages : suppressedMessages).add(op.message.id);
        }
    }
    const mig = loadMigrated();
    const lastRemote = loadLastRemote();

    // notes
    const mediaByNote = {};
    for (const row of Array.isArray(noteMedia) ? noteMedia : []) {
        if (!mediaByNote[row.note_id]) mediaByNote[row.note_id] = row;
    }
    const tagsByNote = {};
    for (const row of Array.isArray(noteTags) ? noteTags : []) {
        (tagsByNote[row.note_id] = tagsByNote[row.note_id] || []).push(row.user_id);
    }
    const visibleByNote = {};
    for (const row of Array.isArray(noteVisible) ? noteVisible : []) {
        (visibleByNote[row.note_id] = visibleByNote[row.note_id] || []).push(row.user_id);
    }
    const remoteNotes = [];
    for (const row of Array.isArray(noteRows) ? noteRows : []) {
        if (pendingNoteDeletes.has(row.id)) continue;
        if (pendingNoteUpserts.has(row.id)) {
            const local = localNotes.find(n => n.id === row.id);
            if (local) { remoteNotes.push(local); continue; }
        }
        const mediaRow = mediaByNote[row.id];
        let media = null;
        if (mediaRow) {
            const local = localNotes.find(n => n.id === row.id);
            const localData = local && local.media
                && local.media.storagePath === mediaRow.storage_path
                && local.media.dataUrl
                && local.media.dataUrl.startsWith('data:')
                ? local.media.dataUrl : null;
            media = { kind: mediaRow.kind,
                dataUrl: localData || noteSigned[mediaRow.storage_path] || '',
                name: mediaRow.storage_path.split('/').pop(),
                storagePath: mediaRow.storage_path,
                storageBucket: 'note-media',
                mime: mediaRow.mime_type || null,
                size: mediaRow.size_bytes || null };
        }
        remoteNotes.push({
            id: row.id, userId: row.user_id,
            owner: profileShape(profiles, row.user_id),
            text: row.text || '', placeName: row.place_name || '',
            lat: row.lat, lng: row.lng, media,
            tags: (tagsByNote[row.id] || []).map(uid => ({
                id: uid, username: profileShape(profiles, uid).username })),
            visibility: row.visibility,
            visibleTo: visibleByNote[row.id] || [],
            createdAt: row.created_at, updatedAt: row.updated_at,
        });
    }
    const remoteNoteIds = new Set(remoteNotes.map(n => n.id));
    const mergedNotes = [...remoteNotes];
    for (const note of localNotes) {
        if (remoteNoteIds.has(note.id) || pendingNoteDeletes.has(note.id)) continue;
        const own = !note.userId || note.userId === me;
        // keep unsynced / not-yet-migrated / never-seen-remotely own
        // notes; an own note that was remote last fetch and is gone now
        // was deleted on another device, and friend notes only ever
        // come from the server
        if (own && (pendingNoteUpserts.has(note.id)
            || !mig.notes.includes(note.id)
            || !lastRemote.notes.includes(note.id))) {
            mergedNotes.push(note);
        }
    }
    saveLocal('notes', mergedNotes);

    // feed
    const tagsByPost = {};
    for (const row of Array.isArray(postTags) ? postTags : []) {
        (tagsByPost[row.post_id] = tagsByPost[row.post_id] || []).push(row.user_id);
    }
    const commentsByPost = {};
    for (const row of Array.isArray(commentRows) ? commentRows : []) {
        (commentsByPost[row.post_id] = commentsByPost[row.post_id] || []).push({
            id: row.id, author: profileShape(profiles, row.user_id),
            text: row.text, createdAt: row.created_at,
        });
    }
    const likesByPost = {};
    for (const row of Array.isArray(likeRows) ? likeRows : []) {
        (likesByPost[row.post_id] = likesByPost[row.post_id] || []).push(row.user_id);
    }
    const remotePosts = [];
    for (const row of Array.isArray(postRows) ? postRows : []) {
        if (pendingFeedDeletes.has(row.id)) continue;
        const local = localPosts.find(p => p.id === row.id);
        if (pendingFeedUpserts.has(row.id) && local) {
            remotePosts.push(local);
            continue;
        }
        let media = null;
        if (row.storage_path) {
            const localData = local && local.media
                && local.media.storagePath === row.storage_path
                && local.media.dataUrl
                && local.media.dataUrl.startsWith('data:')
                ? local.media.dataUrl : null;
            media = { kind: row.media_kind || 'image',
                dataUrl: localData || feedSigned[row.storage_path] || '',
                name: row.storage_path.split('/').pop(),
                storagePath: row.storage_path, storageBucket: 'feed-media' };
        }
        const comments = commentsByPost[row.id] || [];
        if (local) {
            for (const comment of local.comments || []) {
                if (pendingComments.has(comment.id)
                    && !comments.some(c => c.id === comment.id)) {
                    comments.push(comment);
                }
            }
        }
        remotePosts.push({
            id: row.id, noteId: row.note_id || null,
            author: profileShape(profiles, row.user_id),
            caption: row.caption || '', placeName: row.place_name || '',
            lat: row.lat, lng: row.lng, media,
            tags: (tagsByPost[row.id] || []).map(uid => ({
                id: uid, username: profileShape(profiles, uid).username })),
            createdAt: row.created_at, updatedAt: row.updated_at,
            likes: pendingLikes.has(row.id) && local
                ? (local.likes || []) : (likesByPost[row.id] || []),
            comments,
        });
    }
    const remotePostIds = new Set(remotePosts.map(p => p.id));
    const mergedPosts = [...remotePosts];
    for (const post of localPosts) {
        if (remotePostIds.has(post.id) || pendingFeedDeletes.has(post.id)) continue;
        const own = !post.author || !post.author.id || post.author.id === me;
        if (own && (pendingFeedUpserts.has(post.id)
            || !mig.feed.includes(post.id)
            || !lastRemote.feed.includes(post.id))) {
            mergedPosts.push(post);
        }
    }
    saveLocal('feed', mergedPosts);

    // messages
    const mergedMessages = {};
    const remoteMessageIds = new Set();
    for (const row of Array.isArray(messageRows) ? messageRows : []) {
        if (suppressedMessages.has(row.id)) continue;
        remoteMessageIds.add(row.id);
        const friendId = row.sender_id === me ? row.recipient_id : row.sender_id;
        const message = {
            id: row.id, from: row.sender_id === me ? 'me' : 'them',
            kind: row.kind, text: row.body || '',
            reaction: row.reaction || null,
            placeName: Number.isFinite(row.lat)
                ? formatCoords(row.lat, row.lng) : '',
            lat: row.lat, lng: row.lng, ts: row.dot_ts || null,
            readAt: row.read_at || null, createdAt: row.created_at,
        };
        (mergedMessages[friendId] = mergedMessages[friendId] || []).push(message);
    }
    for (const [friendId, thread] of Object.entries(localMessages)) {
        for (const message of thread || []) {
            if (remoteMessageIds.has(message.id)
                || suppressedMessages.has(message.id)) continue;
            const own = !message.from || message.from === 'me';
            if (own && (pendingMessages.has(message.id)
                || !mig.messages.includes(message.id)
                || !lastRemote.messages.includes(message.id))) {
                (mergedMessages[friendId] = mergedMessages[friendId] || [])
                    .push(message);
            }
        }
    }
    for (const thread of Object.values(mergedMessages)) {
        thread.sort((a, b) => (Date.parse(a.createdAt) || 0)
            - (Date.parse(b.createdAt) || 0));
    }
    saveLocal('messages', mergedMessages);

    // dot reactions: my rows rebuild the local toggle state; all rows
    // (mine + reactions on my dots) feed the dot-card counts
    _dotReactionRows = Array.isArray(reactionRows) ? reactionRows : [];
    if (tracker && tracker.userId === me) {
        const state = {};
        for (const row of _dotReactionRows) {
            if (row.user_id !== me) continue;
            const key = tracker.dotReactionKey({ friendId: row.friend_id,
                lat: row.lat, lng: row.lng, ts: row.dot_ts || null });
            const entry = state[key] || { like: false, reaction: null };
            if (row.reaction === 'like') entry.like = true;
            else entry.reaction = row.reaction;
            state[key] = entry;
        }
        for (const op of queue) {
            if (op.type !== 'dot-reaction') continue;
            const key = tracker.dotReactionKey({ friendId: op.friendId,
                lat: op.lat, lng: op.lng, ts: op.ts || null });
            const entry = state[key] || { like: false, reaction: null };
            if (op.reaction === 'like') entry.like = !!op.active;
            else entry.reaction = op.active ? op.reaction
                : (entry.reaction === op.reaction ? null : entry.reaction);
            if (!entry.like && !entry.reaction) delete state[key];
            else state[key] = entry;
        }
        try {
            localStorage.setItem(tracker.reactionsStorageKey(),
                JSON.stringify(state));
        } catch (e) { /* storage unavailable */ }
    }

    // sharing settings: remote own rows are truth (pending local
    // toggles and not-yet-migrated legacy entries win until pushed);
    // incoming rows replace the cache wholesale
    const pendingSharing = new Set(queue.filter(o => o.type === 'sharing-upsert')
        .map(o => o.friendId));
    const rowSettings = (row) => ({
        currentLocation: !!row.show_current_location,
        circles: !!row.show_circles,
        privacyBubbles: !!row.include_privacy_bubbles,
    });
    const remoteOutgoing = {};
    const incoming = {};
    for (const row of Array.isArray(sharingRows) ? sharingRows : []) {
        if (row.user_id === me) remoteOutgoing[row.friend_id] = rowSettings(row);
        else if (row.friend_id === me) incoming[row.user_id] = rowSettings(row);
    }
    const localOutgoing = loadSharingSettings();
    const mergedOutgoing = { ...remoteOutgoing };
    for (const [friendId, settings] of Object.entries(localOutgoing)) {
        if (pendingSharing.has(friendId)
            || (!(friendId in remoteOutgoing)
                && !mig.sharing.includes(friendId)
                && !lastRemote.sharing.includes(friendId))) {
            mergedOutgoing[friendId] = settings;
        }
    }
    const outgoingChanged = JSON.stringify(mergedOutgoing)
        !== JSON.stringify(localOutgoing);
    if (outgoingChanged) saveSharingSettings(mergedOutgoing);
    const incomingChanged = JSON.stringify(incoming)
        !== JSON.stringify(loadIncomingSharingSettings());
    if (incomingChanged) saveIncomingSharingSettings(incoming);

    // saved places: remote wins, exact duplicates (kind + rounded
    // coords + name) collapse and the extra rows get deleted;
    // pending adds / unmigrated local places survive the merge
    const pendingPlaceAdds = new Set(queue.filter(o => o.type === 'place-add')
        .map(o => o.place.id));
    const pendingPlaceDeletes = new Set(queue.filter(o => o.type === 'place-delete')
        .map(o => o.placeId));
    const mergedPlaces = { favourites: [], wantToGo: [] };
    const remotePlaceIds = new Set();
    const seenPlaceKeys = new Set();
    const duplicatePlaceIds = [];
    for (const row of Array.isArray(placeRows) ? placeRows : []) {
        if (pendingPlaceDeletes.has(row.id)) continue;
        if (row.kind !== 'favourite' && row.kind !== 'want_to_go') continue;
        const key = placeDedupeKey(row.kind, row);
        if (seenPlaceKeys.has(key)) { duplicatePlaceIds.push(row.id); continue; }
        seenPlaceKeys.add(key);
        remotePlaceIds.add(row.id);
        mergedPlaces[row.kind === 'want_to_go' ? 'wantToGo' : 'favourites'].push({
            id: row.id,
            name: row.name || formatCoords(row.lat, row.lng),
            lat: row.lat, lng: row.lng,
        });
    }
    const localPlaces = loadPlacesCache(me);
    for (const [localKind, dbKind] of [['favourites', 'favourite'], ['wantToGo', 'want_to_go']]) {
        for (const place of localPlaces[localKind]) {
            if (remotePlaceIds.has(place.id)
                || pendingPlaceDeletes.has(place.id)) continue;
            const key = placeDedupeKey(dbKind, place);
            if (seenPlaceKeys.has(key)) continue; // remote copy wins
            if (pendingPlaceAdds.has(place.id)
                || !mig.places.includes(place.id)
                || !lastRemote.places.includes(place.id)) {
                seenPlaceKeys.add(key);
                mergedPlaces[localKind].push(place);
            }
        }
    }
    if (JSON.stringify(mergedPlaces) !== JSON.stringify(localPlaces)) {
        savePlacesCache(me, mergedPlaces);
    }
    for (const id of duplicatePlaceIds) {
        enqueueSync({ type: 'place-delete', placeId: id });
    }

    // privacy bubbles: remote wins for synced ids (a pending local
    // edit wins until it pushes); local-only bubbles survive until
    // migrated. The merged list lands in the localStorage cache
    // enforcement reads, so checks keep working offline.
    const pendingBubbleUpserts = new Set(queue.filter(o => o.type === 'bubble-upsert')
        .map(o => o.bubble.id));
    const pendingBubbleDeletes = new Set(queue.filter(o => o.type === 'bubble-delete')
        .map(o => o.bubbleId));
    const localBubbles = loadBubblesCache(me);
    // Members per bubble, best effort (table may be missing): on any
    // failure keep the local members instead of wiping them. If
    // members were kept local-only and the table now answers, queue
    // those bubbles so their members upload.
    let remoteMembers = null;
    const ownBubbleIds = (Array.isArray(bubbleRows) ? bubbleRows : []).map(r => r.id);
    if (ownBubbleIds.length) {
        try {
            const memberRows = checkSync(await sb.from('privacy_bubble_members')
                .select('bubble_id, friend_id').in('bubble_id', ownBubbleIds)) || [];
            remoteMembers = {};
            for (const row of Array.isArray(memberRows) ? memberRows : []) {
                (remoteMembers[row.bubble_id] = remoteMembers[row.bubble_id] || [])
                    .push(row.friend_id);
            }
        } catch (e) {
            if (isMissingTableError(e)) saveLocal('bubble-members-local', true);
            else console.warn('Bubble members load failed, keeping saved copy', e);
        }
    }
    const membersWereLocal = loadLocal('bubble-members-local', false) === true;
    const mergedBubbles = [];
    const remoteBubbleIds = new Set();
    const bubblesToRepush = [];
    for (const row of Array.isArray(bubbleRows) ? bubbleRows : []) {
        if (pendingBubbleDeletes.has(row.id)) continue;
        remoteBubbleIds.add(row.id);
        const local = localBubbles.find(b => b.id === row.id);
        if (pendingBubbleUpserts.has(row.id) && local) {
            mergedBubbles.push(local);
            continue;
        }
        const remoteList = remoteMembers ? (remoteMembers[row.id] || []) : null;
        const localList = local && Array.isArray(local.members) ? local.members : [];
        let members;
        if (remoteList === null) {
            members = localList;
        } else if (membersWereLocal
                && JSON.stringify([...localList].sort())
                    !== JSON.stringify([...remoteList].sort())) {
            members = localList;
            bubblesToRepush.push(row.id);
        } else {
            members = remoteList;
        }
        mergedBubbles.push({
            id: row.id, name: row.name || '',
            lat: row.lat, lng: row.lng,
            radius: clampBubbleRadius(row.radius_m),
            members,
        });
    }
    for (const bubble of localBubbles) {
        if (remoteBubbleIds.has(bubble.id)
            || pendingBubbleDeletes.has(bubble.id)) continue;
        if (pendingBubbleUpserts.has(bubble.id)
            || !mig.bubbles.includes(bubble.id)
            || !lastRemote.bubbles.includes(bubble.id)) {
            mergedBubbles.push(bubble);
        }
    }
    if (JSON.stringify(mergedBubbles) !== JSON.stringify(localBubbles)) {
        saveBubblesCache(me, mergedBubbles);
    }
    if (remoteMembers && membersWereLocal && !bubblesToRepush.length) {
        saveLocal('bubble-members-local', false);
    }
    for (const id of bubblesToRepush) {
        const bubble = mergedBubbles.find(b => b.id === id);
        if (bubble) enqueueSync({ type: 'bubble-upsert', bubble: { ...bubble } });
    }

    saveLocal('schema2-remote', {
        notes: [...remoteNoteIds], feed: [...remotePostIds],
        messages: [...remoteMessageIds],
        places: [...remotePlaceIds], bubbles: [...remoteBubbleIds],
        sharing: Object.keys(remoteOutgoing),
    });
    _syncLastFetchAt = Date.now();
    renderNoteMarkers();
    renderFeed();
    renderMessagesList();
    if (_openThreadFriend) renderThread();
    if (_openDot) renderDotReactions();
    if (outgoingChanged) {
        const profileModal = document.getElementById('profile-modal');
        if (profileModal && profileModal.style.display !== 'none'
            && profileModal.style.display !== '') renderSharingSettings();
    }
    if (incomingChanged && tracker && tracker.userId === me) {
        // a friend changed what they share with me: re-enforce now,
        // and reload friend points if Show friends is on (a friend
        // who shared nothing was never fetched; one who stopped
        // sharing drops out)
        tracker.renderFriendIcons();
        tracker.updateMask();
        const slider = document.getElementById('show-friends-slider');
        if (slider && slider.checked) await tracker.loadFriendsLocations();
    }
    return true;
}

async function initSchema2Sync() {
    const me = syncMe();
    if (!me) return;
    if (_syncInFlight && _syncInitFor === me) return _syncInFlight;
    _syncInitFor = me;
    _syncInFlight = (async () => {
        updateSyncStatus();
        const flushed = await flushSyncQueue();
        if (syncMe() !== me) return;
        if (flushed) {
            await migrateLocalSync();
            if (syncMe() !== me) return;
            await migrateLocalSync2();
            if (syncMe() !== me) return;
            await migrateLocalSync3();
            await flushSyncQueue();
        }
        if (syncMe() !== me) return;
        try { await fetchRemoteSync(); }
        catch (e) { console.warn('Sync load failed, keeping saved copy', e); }
        if (syncMe() !== me) return;
        await redeemPendingInvite();
        await fetchPerksSync();
        await fetchGamesSync();
        updateSyncStatus();
    })();
    try { await _syncInFlight; }
    finally { _syncInFlight = null; }
}

async function refreshSchema2Sync(force) {
    if (!syncMe()) return;
    if (!force && Date.now() - _syncLastFetchAt < 15000) return;
    await flushSyncQueue();
    try { await fetchRemoteSync(); }
    catch (e) { console.warn('Sync refresh failed, keeping saved copy', e); }
    await fetchPerksSync();
    await fetchGamesSync();
    updateSyncStatus();
}
window.addEventListener('online', () => {
    if (syncMe()) initSchema2Sync();
});


// friends (normalised + cached for pickers / messages)
let _friendsCache = { userId: null, list: null, promise: null };
async function getFriends() {
    if (!currentProfile) return [];
    const forUser = currentProfile.id;
    if (_friendsCache.userId === forUser && _friendsCache.list) return _friendsCache.list;
    if (_friendsCache.userId === forUser && _friendsCache.promise) return _friendsCache.promise;
    const promise = loadFriends(forUser).then(friendships => {
        const list = friendships.map(f => {
            const mine = f.user_id_1 === forUser;
            const info = (mine ? f.friend2 : f.friend1) || {};
            return { id: mine ? f.user_id_2 : f.user_id_1,
                username: info.username || 'Friend',
                color: info.color || null, avatar_url: info.avatar_url || null,
                dot_skin: info.dot_skin || null };
        });
        if (currentProfile && currentProfile.id === forUser) {
            _friendsCache = { userId: forUser, list, promise: null };
        }
        return list;
    });
    _friendsCache = { userId: forUser, list: null, promise };
    return promise;
}

// media attach: images downscaled + recompressed, video capped small
// because localStorage holds the data URL on this device.
const VIDEO_MAX_BYTES = 2.5 * 1024 * 1024;
const IMAGE_MAX_CHARS = 1800000;
async function readMediaFile(file) {
    if (!file) return null;
    if (file.type.startsWith('video/')) {
        if (file.size > VIDEO_MAX_BYTES) {
            throw new Error('Video too large — max 2.5 MB');
        }
        const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Could not read video'));
            reader.readAsDataURL(file);
        });
        return { kind: 'video', dataUrl, name: file.name || 'video' };
    }
    if (file.type.startsWith('image/')) {
        const url = URL.createObjectURL(file);
        try {
            const img = await new Promise((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('Could not read photo'));
                el.src = url;
            });
            const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight, 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            if (dataUrl.length > IMAGE_MAX_CHARS) dataUrl = canvas.toDataURL('image/jpeg', 0.6);
            if (dataUrl.length > IMAGE_MAX_CHARS) throw new Error('Photo too large');
            return { kind: 'image', dataUrl, name: file.name || 'photo' };
        } finally { URL.revokeObjectURL(url); }
    }
    throw new Error('Photo or video only');
}
function renderMediaPreview(el, media) {
    el.innerHTML = '';
    el.classList.toggle('hidden', !media);
    if (!media) return;
    if (media.kind === 'video') {
        const video = document.createElement('video');
        video.src = media.dataUrl;
        video.controls = true;
        video.playsInline = true;
        el.appendChild(video);
    } else {
        const img = document.createElement('img');
        img.src = media.dataUrl;
        img.alt = '';
        el.appendChild(img);
    }
}
function wireMediaPicker(inputId, previewId, removeId, statusId, state) {
    const input = document.getElementById(inputId);
    const preview = document.getElementById(previewId);
    const remove = document.getElementById(removeId);
    const status = document.getElementById(statusId);
    const sync = () => {
        renderMediaPreview(preview, state.media);
        remove.classList.toggle('hidden', !state.media);
    };
    input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        status.textContent = '';
        try {
            state.media = await readMediaFile(file);
            sync();
        } catch (e) {
            status.textContent = e.message || 'Could not attach';
        }
    });
    remove.addEventListener('click', () => { state.media = null; sync(); });
    return sync;
}
function renderFriendPicker(el, emptyEl, friends, selected) {
    el.innerHTML = '';
    if (emptyEl) emptyEl.style.display = friends.length ? 'none' : '';
    for (const friend of friends) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'friend-chip' + (selected.has(friend.id) ? ' active' : '');
        chip.setAttribute('aria-pressed', selected.has(friend.id) ? 'true' : 'false');
        chip.dataset.friendId = friend.id;
        const avatar = document.createElement('span');
        avatar.className = 'friend-chip-avatar';
        fillAvatar(avatar, friend);
        const name = document.createElement('span');
        name.textContent = friend.username;
        chip.append(avatar, name);
        chip.addEventListener('click', () => {
            if (selected.has(friend.id)) selected.delete(friend.id);
            else selected.add(friend.id);
            chip.classList.toggle('active', selected.has(friend.id));
            chip.setAttribute('aria-pressed', selected.has(friend.id) ? 'true' : 'false');
        });
        el.appendChild(chip);
    }
}

// ---- notes ------------------------------------------------------------
let _noteDraft = null; // {id|null, lat, lng, media, tags:Set, visibility, visibleTo:Set}
let _syncNoteMedia = null;
function renderNoteMarkers() {
    renderNotesList();
    if (!tracker || !tracker.map || !tracker.noteLayer) return;
    tracker.noteLayer.clearLayers();
    if (!localUserId()) return;
    const glyph = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    for (const note of loadNotes()) {
        const marker = L.marker([note.lat, note.lng], {
            icon: L.divIcon({
                className: 'note-marker-icon',
                html: `<div class="note-marker">${glyph}</div>`,
                iconSize: [34, 34], iconAnchor: [17, 17],
            }),
            keyboard: false, title: note.placeName || 'Note', zIndexOffset: 400,
        }).addTo(tracker.noteLayer);
        marker.on('click', () => openNoteView(note.id));
    }
}
function renderNotesList() {
    const el = document.getElementById('notes-list');
    const empty = document.getElementById('notes-empty');
    if (!el) return;
    const notes = loadNotes().slice()
        .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
    el.innerHTML = '';
    for (const note of notes) {
        const item = document.createElement('div');
        item.className = 'place-item';
        const icon = document.createElement('span');
        icon.className = 'place-item-icon note';
        icon.textContent = '✎';
        icon.setAttribute('aria-hidden', 'true');
        const name = document.createElement('button');
        name.type = 'button';
        name.className = 'place-item-name';
        const mine = !note.userId || note.userId === localUserId();
        const label = note.text
            ? `${note.placeName || formatCoords(note.lat, note.lng)} — ${note.text}`
            : (note.placeName || formatCoords(note.lat, note.lng));
        name.textContent = mine ? label
            : `${(note.owner && note.owner.username) || 'Friend'}: ${label}`;
        name.addEventListener('click', () => openNoteView(note.id));
        item.append(icon, name);
        el.appendChild(item);
    }
    if (empty) empty.style.display = notes.length ? 'none' : '';
}
async function openNoteEditor({ note = null, lat, lng, placeName = '' } = {}) {
    if (!currentProfile) { window.openMapperAuth(false); return; }
    if (note && note.userId && note.userId !== currentProfile.id) return;
    closePlacesPanel();
    closeDotCard();
    _noteDraft = {
        id: note ? note.id : null,
        lat: note ? note.lat : lat,
        lng: note ? note.lng : lng,
        media: note ? (note.media || null) : null,
        tags: new Set(note ? (note.tags || []).map(t => t.id) : []),
        visibility: note ? (note.visibility || 'private') : 'private',
        visibleTo: new Set(note ? (note.visibleTo || []) : []),
        createdAt: note ? note.createdAt : null,
    };
    document.getElementById('note-editor-title').textContent = note ? 'Edit note' : 'Add note';
    document.getElementById('note-place').value =
        note ? (note.placeName || '') : (placeName || formatCoords(lat, lng));
    document.getElementById('note-text').value = note ? (note.text || '') : '';
    document.getElementById('note-editor-status').textContent = '';
    document.getElementById('note-delete').classList.toggle('hidden', !note);
    document.querySelectorAll('#note-visibility button').forEach(btn =>
        btn.classList.toggle('active', btn.dataset.visibility === _noteDraft.visibility));
    document.getElementById('note-visible-to')
        .classList.toggle('hidden', _noteDraft.visibility !== 'select');
    if (_syncNoteMedia) _syncNoteMedia();
    document.getElementById('note-editor').classList.remove('hidden');
    const friends = await getFriends();
    if (!_noteDraft) return;
    renderFriendPicker(document.getElementById('note-tags'),
        document.getElementById('note-tags-empty'), friends, _noteDraft.tags);
    renderFriendPicker(document.getElementById('note-visible-to'), null,
        friends, _noteDraft.visibleTo);
}
function closeNoteEditor() {
    const el = document.getElementById('note-editor');
    if (el) el.classList.add('hidden');
    _noteDraft = null;
}
async function saveNote() {
    if (!_noteDraft || !currentProfile) return;
    const status = document.getElementById('note-editor-status');
    const text = document.getElementById('note-text').value.trim();
    if (!text && !_noteDraft.media) { status.textContent = 'Add a note or photo'; return; }
    const friends = await getFriends();
    const byId = Object.fromEntries(friends.map(f => [f.id, f]));
    const now = new Date().toISOString();
    const note = {
        id: _noteDraft.id || localId(),
        userId: currentProfile.id, owner: myAuthor(),
        text,
        placeName: document.getElementById('note-place').value.trim()
            || formatCoords(_noteDraft.lat, _noteDraft.lng),
        lat: _noteDraft.lat, lng: _noteDraft.lng,
        media: _noteDraft.media,
        tags: [..._noteDraft.tags].filter(id => byId[id])
            .map(id => ({ id, username: byId[id].username })),
        visibility: _noteDraft.visibility,
        visibleTo: _noteDraft.visibility === 'select' ? [..._noteDraft.visibleTo] : [],
        createdAt: _noteDraft.createdAt || now,
        updatedAt: now,
    };
    const notes = loadNotes().filter(n => n.id !== note.id);
    notes.push(note);
    if (!saveLocal('notes', notes)) { status.textContent = 'Storage full'; return; }
    const feedSync = syncNoteToFeed(note);
    enqueueSync({ type: 'note-upsert', note });
    if (feedSync.post) enqueueSync({ type: 'feed-upsert', post: feedSync.post });
    else if (feedSync.deletedPostId) {
        enqueueSync({ type: 'feed-delete', postId: feedSync.deletedPostId,
            storagePath: feedSync.deletedStoragePath || null });
    }
    closeNoteEditor();
    renderNoteMarkers();
    openNoteView(note.id);
}
function deleteNote(id) {
    const note = loadNotes().find(n => n.id === id);
    if (note && note.userId && note.userId !== localUserId()) return;
    const linked = loadFeedPosts().find(post => post.noteId === id);
    saveLocal('notes', loadNotes().filter(n => n.id !== id));
    saveLocal('feed', loadFeedPosts().filter(post => post.noteId !== id));
    if (linked) {
        enqueueSync({ type: 'feed-delete', postId: linked.id,
            storagePath: linked.media && linked.media.storageBucket === 'feed-media'
                ? linked.media.storagePath : null });
    }
    enqueueSync({ type: 'note-delete', noteId: id });
    renderNoteMarkers();
    renderFeed();
}
let _openNoteId = null;
function openNoteView(id) {
    const note = loadNotes().find(n => n.id === id);
    if (!note) return;
    _openNoteId = id;
    closePlacesPanel();
    document.getElementById('note-view-place').textContent =
        note.placeName || formatCoords(note.lat, note.lng);
    document.getElementById('note-view-date').textContent = formatDotDate(note.createdAt);
    renderMediaPreview(document.getElementById('note-view-media'), note.media || null);
    document.getElementById('note-view-text').textContent = note.text || '';
    document.getElementById('note-view-tags').textContent = (note.tags || []).length
        ? 'With ' + note.tags.map(t => t.username).join(', ') : '';
    const mine = !note.userId || note.userId === localUserId();
    const visibilityLabel = note.visibility === 'friends' ? 'Friends'
        : note.visibility === 'select' ? 'Select friends' : 'Private';
    document.getElementById('note-view-visibility').textContent = mine
        ? visibilityLabel
        : `${(note.owner && note.owner.username) || 'Friend'} · ${visibilityLabel}`;
    document.getElementById('note-view-edit').classList.toggle('hidden', !mine);
    document.getElementById('note-view-delete').classList.toggle('hidden', !mine);
    document.getElementById('note-view').classList.remove('hidden');
}
function closeNoteView() {
    const el = document.getElementById('note-view');
    if (el) el.classList.add('hidden');
    _openNoteId = null;
}
_syncNoteMedia = wireMediaPicker('note-media-input', 'note-media-preview',
    'note-media-remove', 'note-editor-status',
    { get media() { return _noteDraft ? _noteDraft.media : null; },
      set media(v) { if (_noteDraft) _noteDraft.media = v; } });
document.querySelectorAll('#note-visibility button').forEach(btn => {
    btn.addEventListener('click', () => {
        if (!_noteDraft) return;
        _noteDraft.visibility = btn.dataset.visibility;
        document.querySelectorAll('#note-visibility button').forEach(b =>
            b.classList.toggle('active', b === btn));
        document.getElementById('note-visible-to')
            .classList.toggle('hidden', _noteDraft.visibility !== 'select');
    });
});
document.getElementById('note-save').addEventListener('click', saveNote);
document.getElementById('note-cancel').addEventListener('click', closeNoteEditor);
document.getElementById('note-editor-close').addEventListener('click', closeNoteEditor);
document.getElementById('note-editor').addEventListener('click', (e) => {
    if (e.target.id === 'note-editor') closeNoteEditor();
});
document.getElementById('note-delete').addEventListener('click', async () => {
    if (!_noteDraft || !_noteDraft.id) return;
    const id = _noteDraft.id;
    if (!await confirmDialog({ title: 'Delete note?', message: '', confirmLabel: 'Delete' })) return;
    closeNoteEditor();
    deleteNote(id);
});
document.getElementById('note-view-close').addEventListener('click', closeNoteView);
document.getElementById('note-view').addEventListener('click', (e) => {
    if (e.target.id === 'note-view') closeNoteView();
});
document.getElementById('note-view-edit').addEventListener('click', () => {
    const note = loadNotes().find(n => n.id === _openNoteId);
    closeNoteView();
    if (note) openNoteEditor({ note });
});
document.getElementById('note-view-delete').addEventListener('click', async () => {
    const id = _openNoteId;
    if (!id) return;
    if (!await confirmDialog({ title: 'Delete note?', message: '', confirmLabel: 'Delete' })) return;
    closeNoteView();
    deleteNote(id);
});
document.getElementById('note-view-map').addEventListener('click', () => {
    const note = loadNotes().find(n => n.id === _openNoteId);
    closeNoteView();
    switchTab('map');
    if (note && tracker && tracker.map) {
        panMapTo(tracker.map, [note.lat, note.lng]);
    }
});
document.getElementById('add-note-btn').addEventListener('click', () => {
    const center = tracker && tracker.map ? tracker.map.getCenter() : null;
    const lat = center ? center.lat : 0;
    const lng = center ? center.lng : 0;
    openNoteEditor({ lat, lng, placeName: formatCoords(lat, lng) });
});
document.getElementById('dot-card-note').addEventListener('click', () => {
    if (!_openDot) return;
    const dot = _openDot;
    openNoteEditor({ lat: dot.lat, lng: dot.lng,
        placeName: dot.username ? `${dot.username} — ${formatCoords(dot.lat, dot.lng)}`
            : formatCoords(dot.lat, dot.lng) });
});

// ---- feed -------------------------------------------------------------
function myAuthor() {
    return currentProfile ? { id: currentProfile.id,
        username: currentProfile.username || 'Me',
        color: currentProfile.color || null,
        avatar_url: currentProfile.avatar_url || null } : null;
}
// A note with a photo/video also posts to the feed (linked by noteId;
// editing or deleting the note updates or removes the post). Feed
// posts are friends-visible in schema-v2, so a private note never
// posts — making a note private removes its linked post.
function syncNoteToFeed(note) {
    let posts = loadFeedPosts();
    const existing = posts.find(post => post.noteId === note.id);
    if (!note.media || note.visibility === 'private') {
        if (existing) {
            saveLocal('feed', posts.filter(post => post.noteId !== note.id));
            renderFeed();
            return { deletedPostId: existing.id,
                deletedStoragePath: existing.media
                    && existing.media.storageBucket === 'feed-media'
                    ? existing.media.storagePath : null };
        }
        renderFeed();
        return {};
    }
    const keepMedia = existing && existing.media && note.media
        && existing.media.dataUrl === note.media.dataUrl
        ? existing.media : note.media;
    const fields = { caption: note.text, placeName: note.placeName,
        lat: note.lat, lng: note.lng, media: keepMedia, tags: note.tags,
        updatedAt: note.updatedAt };
    let post = existing;
    if (existing) Object.assign(existing, fields);
    else {
        post = { id: localId(), noteId: note.id, author: myAuthor(),
            createdAt: note.createdAt, likes: [], comments: [], ...fields };
        posts.push(post);
    }
    saveLocal('feed', posts);
    renderFeed();
    return { post };
}
function renderFeed() {
    const list = document.getElementById('feed-list');
    const empty = document.getElementById('feed-empty');
    if (!list) return;
    const posts = loadFeedPosts().slice()
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    list.innerHTML = '';
    for (const post of posts) list.appendChild(feedCard(post));
    if (empty) empty.style.display = posts.length ? 'none' : '';
}
function feedCard(post) {
    const me = localUserId();
    const card = document.createElement('article');
    card.className = 'feed-card';
    card.dataset.postId = post.id;

    const head = document.createElement('div');
    head.className = 'feed-card-head';
    const avatar = document.createElement('span');
    avatar.className = 'feed-avatar';
    fillAvatar(avatar, post.author || {});
    const title = document.createElement('div');
    title.className = 'feed-card-title';
    const author = document.createElement('span');
    author.className = 'feed-author';
    author.textContent = (post.author && post.author.username) || 'Me';
    const placeLine = [post.placeName, formatDotDate(post.createdAt)]
        .filter(Boolean).join(' · ');
    let placeEl;
    if (Number.isFinite(post.lat) && Number.isFinite(post.lng)) {
        placeEl = document.createElement('button');
        placeEl.type = 'button';
        placeEl.addEventListener('click', () => {
            switchTab('map');
            if (tracker && tracker.map) panMapTo(tracker.map, [post.lat, post.lng]);
        });
    } else {
        placeEl = document.createElement('span');
    }
    placeEl.className = 'feed-place';
    placeEl.textContent = placeLine;
    title.append(author, placeEl);
    head.append(avatar, title);
    if (post.author && post.author.id === me) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'feed-delete';
        del.textContent = 'Delete';
        del.addEventListener('click', async () => {
            if (!await confirmDialog({ title: 'Delete post?', message: '', confirmLabel: 'Delete' })) return;
            saveLocal('feed', loadFeedPosts().filter(p => p.id !== post.id));
            enqueueSync({ type: 'feed-delete', postId: post.id,
                storagePath: post.media && post.media.storageBucket === 'feed-media'
                    ? post.media.storagePath : null });
            renderFeed();
        });
        head.appendChild(del);
    }
    card.appendChild(head);

    if (post.media) {
        const media = document.createElement('div');
        media.className = 'feed-media';
        renderMediaPreview(media, post.media);
        media.classList.remove('hidden');
        card.appendChild(media);
    }
    if (post.caption) {
        const caption = document.createElement('p');
        caption.className = 'feed-caption';
        caption.textContent = post.caption;
        card.appendChild(caption);
    }
    if ((post.tags || []).length) {
        const tags = document.createElement('p');
        tags.className = 'feed-tags';
        tags.textContent = 'With ' + post.tags.map(t => t.username).join(', ');
        card.appendChild(tags);
    }

    const actions = document.createElement('div');
    actions.className = 'feed-actions';
    const liked = (post.likes || []).includes(me);
    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.className = 'feed-action feed-like' + (liked ? ' active' : '');
    likeBtn.setAttribute('aria-pressed', liked ? 'true' : 'false');
    likeBtn.innerHTML = '<span class="feed-like-symbol" aria-hidden="true">♥</span>';
    const likeLabel = document.createElement('span');
    likeLabel.textContent = `Like${(post.likes || []).length ? ' ' + post.likes.length : ''}`;
    likeBtn.appendChild(likeLabel);
    likeBtn.addEventListener('click', () => {
        const posts = loadFeedPosts();
        const target = posts.find(p => p.id === post.id);
        if (!target) return;
        target.likes = target.likes || [];
        target.likes = target.likes.includes(me)
            ? target.likes.filter(id => id !== me) : [...target.likes, me];
        saveLocal('feed', posts);
        enqueueSync({ type: 'feed-like', postId: post.id,
            liked: target.likes.includes(me) });
        renderFeed();
    });
    const commentBtn = document.createElement('button');
    commentBtn.type = 'button';
    commentBtn.className = 'feed-action feed-comment-toggle';
    commentBtn.textContent = `Comment${(post.comments || []).length ? ' ' + post.comments.length : ''}`;
    const shareBtn = document.createElement('button');
    shareBtn.type = 'button';
    shareBtn.className = 'feed-action feed-share';
    shareBtn.textContent = 'Share';
    shareBtn.addEventListener('click', () => openFeedSharePreview(post, shareBtn));
    actions.append(likeBtn, commentBtn, shareBtn);
    card.appendChild(actions);

    const comments = document.createElement('div');
    comments.className = 'feed-comments hidden';
    for (const comment of post.comments || []) {
        const row = document.createElement('p');
        row.className = 'feed-comment';
        const who = document.createElement('b');
        who.textContent = (comment.author && comment.author.username) || 'Me';
        row.append(who, document.createTextNode(' ' + comment.text));
        comments.appendChild(row);
    }
    const form = document.createElement('form');
    form.className = 'feed-comment-form';
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Comment';
    input.setAttribute('aria-label', 'Comment');
    const send = document.createElement('button');
    send.type = 'submit';
    send.textContent = 'Post';
    form.append(input, send);
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        const posts = loadFeedPosts();
        const target = posts.find(p => p.id === post.id);
        if (!target) return;
        const comment = { id: localId(), author: myAuthor(), text,
            createdAt: new Date().toISOString() };
        target.comments = [...(target.comments || []), comment];
        saveLocal('feed', posts);
        enqueueSync({ type: 'feed-comment', postId: post.id, comment });
        renderFeed();
        const fresh = document.querySelector(
            `.feed-card[data-post-id="${post.id}"] .feed-comments`);
        if (fresh) fresh.classList.remove('hidden');
    });
    comments.appendChild(form);
    commentBtn.addEventListener('click', () => {
        comments.classList.toggle('hidden');
        if (!comments.classList.contains('hidden')) input.focus();
    });
    card.appendChild(comments);
    return card;
}

// ---- feed post share image ------------------------------------------
// Sharing a post shares a rendered image of the post itself (photo,
// caption, place, author) — never the current location or a map photo.
let _feedShare = null; // {blob, file, url, post}

function loadShareImage(src) {
    return new Promise(resolve => {
        if (!src) return resolve(null);
        const img = new Image();
        if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
        const timer = setTimeout(() => resolve(null), 6000);
        img.onload = () => { clearTimeout(timer); resolve(img); };
        img.onerror = () => { clearTimeout(timer); resolve(null); };
        img.src = src;
    });
}
function loadShareVideoFrame(src) {
    return new Promise(resolve => {
        if (!src) return resolve(null);
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        if (/^https?:/i.test(src)) video.crossOrigin = 'anonymous';
        const timer = setTimeout(() => resolve(null), 6000);
        video.onloadedmetadata = () => {
            try { video.currentTime = Math.min(0.1, (video.duration || 1) / 2); }
            catch (e) { clearTimeout(timer); resolve(null); }
        };
        video.onseeked = () => { clearTimeout(timer); resolve(video); };
        video.onerror = () => { clearTimeout(timer); resolve(null); };
        video.src = src;
    });
}
function wrapShareText(ctx, text, maxWidth, maxLines) {
    const lines = [];
    for (const para of String(text || '').split('\n')) {
        let line = '';
        for (const word of para.split(/\s+/).filter(Boolean)) {
            const next = line ? line + ' ' + word : word;
            if (ctx.measureText(next).width <= maxWidth || !line) line = next;
            else { lines.push(line); line = word; }
            if (lines.length >= maxLines) break;
        }
        if (line && lines.length < maxLines) lines.push(line);
        if (lines.length >= maxLines) break;
    }
    return lines;
}
async function renderFeedPostImage(post, withPhoto = true) {
    const W = 1080, pad = 64;
    const author = post.author || {};
    const username = author.username || 'Me';
    const color = /^#[0-9a-f]{6}$/i.test(author.color || '') ? author.color : '#1d6a43';
    const placeLine = [post.placeName, formatDotDate(post.createdAt)]
        .filter(Boolean).join(' · ');
    const tagsLine = (post.tags || []).length
        ? 'With ' + post.tags.map(t => t.username).join(', ') : '';

    let photo = null, photoW = 0, photoH = 0;
    if (withPhoto && post.media && post.media.dataUrl) {
        photo = post.media.kind === 'video'
            ? await loadShareVideoFrame(post.media.dataUrl)
            : await loadShareImage(post.media.dataUrl);
        if (photo) {
            photoW = photo.videoWidth || photo.naturalWidth || 0;
            photoH = photo.videoHeight || photo.naturalHeight || 0;
            if (!photoW || !photoH) photo = null;
        }
    }
    const avatar = withPhoto && author.avatar_url
        ? await loadShareImage(author.avatar_url) : null;

    const measure = document.createElement('canvas').getContext('2d');
    measure.font = '400 42px Inter, system-ui, sans-serif';
    const captionLines = post.caption
        ? wrapShareText(measure, post.caption, W - pad * 2, 6) : [];
    const headerH = 168;
    const imgH = photo
        ? Math.round(Math.max(540, Math.min(1080, W * photoH / photoW))) : 0;
    const captionH = captionLines.length ? captionLines.length * 58 + 36 : 0;
    const tagsH = tagsLine ? 56 : 0;
    const footerH = 120;
    const H = headerH + imgH + captionH + tagsH + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'middle';

    // author header
    const avR = 48, avX = pad + avR, avY = headerH / 2;
    ctx.save();
    ctx.beginPath(); ctx.arc(avX, avY, avR, 0, Math.PI * 2); ctx.clip();
    if (avatar) {
        ctx.drawImage(avatar, avX - avR, avY - avR, avR * 2, avR * 2);
    } else {
        ctx.fillStyle = color;
        ctx.fillRect(avX - avR, avY - avR, avR * 2, avR * 2);
        ctx.fillStyle = getContrastColor(color);
        ctx.font = '700 48px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(username.trim().charAt(0).toUpperCase() || '?', avX, avY + 2);
        ctx.textAlign = 'left';
    }
    ctx.restore();
    ctx.fillStyle = '#12291c';
    ctx.font = '700 46px Inter, system-ui, sans-serif';
    ctx.fillText(username, pad + avR * 2 + 28, placeLine ? avY - 30 : avY,
        W - pad * 2 - avR * 2 - 28);
    if (placeLine) {
        ctx.fillStyle = '#55705f';
        ctx.font = '600 34px Inter, system-ui, sans-serif';
        ctx.fillText(placeLine, pad + avR * 2 + 28, avY + 32,
            W - pad * 2 - avR * 2 - 28);
    }

    // photo, cover-cropped
    let y = headerH;
    if (photo) {
        const scale = Math.max(W / photoW, imgH / photoH);
        const dw = photoW * scale, dh = photoH * scale;
        ctx.drawImage(photo, (W - dw) / 2, y + (imgH - dh) / 2, dw, dh);
        y += imgH;
    }

    // caption + tags
    if (captionLines.length) {
        ctx.fillStyle = '#12291c';
        ctx.font = '400 42px Inter, system-ui, sans-serif';
        captionLines.forEach((line, i) =>
            ctx.fillText(line, pad, y + 52 + i * 58));
        y += captionH;
    }
    if (tagsLine) {
        ctx.fillStyle = '#1d6a43';
        ctx.font = '600 36px Inter, system-ui, sans-serif';
        ctx.fillText(tagsLine, pad, y + 28, W - pad * 2);
        y += tagsH;
    }

    // footer
    ctx.fillStyle = '#e7f4ec';
    ctx.fillRect(0, H - footerH, W, footerH);
    ctx.fillStyle = '#1d6a43';
    ctx.beginPath(); ctx.arc(pad + 16, H - footerH / 2, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(pad + 16, H - footerH / 2, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#12291c';
    ctx.font = '750 44px Inter, system-ui, sans-serif';
    ctx.fillText('Mapper', pad + 52, H - footerH / 2 + 2);

    return new Promise((resolve, reject) => {
        try { canvas.toBlob(b => b ? resolve(b) : reject(new Error('empty')), 'image/png'); }
        catch (e) { reject(e); }
    });
}
async function openFeedSharePreview(post, btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
    try {
        let blob;
        try { blob = await renderFeedPostImage(post, true); }
        catch (e) { blob = await renderFeedPostImage(post, false); }
        if (_feedShare && _feedShare.url) URL.revokeObjectURL(_feedShare.url);
        _feedShare = { blob, post,
            file: new File([blob], 'mapper-post.png', { type: 'image/png' }),
            url: URL.createObjectURL(blob) };
        document.getElementById('feed-share-img').src = _feedShare.url;
        document.getElementById('feed-share-status').textContent = '';
        document.getElementById('feed-share-preview').classList.remove('hidden');
    } catch (e) {
        if (btn) btn.textContent = 'Could not create image';
        setTimeout(() => { if (btn) btn.textContent = 'Share'; }, 1800);
    } finally {
        if (btn) {
            btn.disabled = false;
            if (btn.textContent === 'Creating…') btn.textContent = 'Share';
        }
    }
}
function closeFeedSharePreview() {
    const el = document.getElementById('feed-share-preview');
    if (el) el.classList.add('hidden');
}
function saveFeedShareImage() {
    if (!_feedShare) return;
    const url = URL.createObjectURL(_feedShare.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mapper-post.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    document.getElementById('feed-share-status').textContent = 'Saved';
}
document.getElementById('feed-share-close').addEventListener('click', closeFeedSharePreview);
document.getElementById('feed-share-preview').addEventListener('click', (e) => {
    if (e.target.id === 'feed-share-preview') closeFeedSharePreview();
});
document.getElementById('feed-share-save').addEventListener('click', saveFeedShareImage);
document.getElementById('feed-share-send').addEventListener('click', async () => {
    if (!_feedShare) return;
    const post = _feedShare.post;
    const text = [post.caption, post.placeName].filter(Boolean).join(' — ');
    const data = { files: [_feedShare.file], title: 'Mapper', text };
    if (navigator.canShare && navigator.canShare(data)) {
        try { await navigator.share(data); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
    }
    saveFeedShareImage();
});

// ---- messages ---------------------------------------------------------
const REACTION_SYMBOLS = { like: '♥', fire: '🔥', wow: '😮', clap: '👏' };
let _openThreadFriend = null;
function threadPreview(message) {
    if (!message) return '';
    if (message.kind === 'reaction') {
        return `${REACTION_SYMBOLS[message.reaction] || '♥'} ${message.placeName || ''}`.trim();
    }
    return message.text || '';
}
async function renderMessagesList() {
    const list = document.getElementById('messages-list');
    const empty = document.getElementById('messages-empty');
    if (!list) return;
    const friends = await getFriends();
    const all = loadMessages();
    const rows = friends.map(friend => {
        const thread = all[friend.id] || [];
        return { friend, last: thread[thread.length - 1] || null };
    }).sort((a, b) =>
        (Date.parse(b.last?.createdAt) || 0) - (Date.parse(a.last?.createdAt) || 0));
    list.innerHTML = '';
    for (const { friend, last } of rows) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'message-row';
        row.dataset.friendId = friend.id;
        const avatar = document.createElement('span');
        avatar.className = 'message-avatar';
        fillAvatar(avatar, friend);
        const main = document.createElement('span');
        main.className = 'message-row-main';
        const name = document.createElement('span');
        name.className = 'message-name';
        name.textContent = friend.username;
        const preview = document.createElement('span');
        preview.className = 'message-preview';
        preview.textContent = threadPreview(last);
        main.append(name, preview);
        row.append(avatar, main);
        if (last) {
            const time = document.createElement('span');
            time.className = 'message-time';
            time.textContent = formatDotDate(last.createdAt);
            row.appendChild(time);
        }
        row.addEventListener('click', () => openThread(friend));
        list.appendChild(row);
    }
    if (empty) empty.style.display = friends.length ? 'none' : '';
}
function renderThread() {
    const box = document.getElementById('thread-messages');
    const empty = document.getElementById('thread-empty');
    if (!box || !_openThreadFriend) return;
    const thread = loadMessages()[_openThreadFriend.id] || [];
    box.innerHTML = '';
    for (const message of thread) {
        const bubble = document.createElement('div');
        bubble.className = 'thread-bubble' + (message.from === 'me' ? ' mine' : '');
        if (message.kind === 'reaction') {
            bubble.classList.add('thread-reaction');
            const symbol = document.createElement('span');
            symbol.className = 'thread-reaction-symbol';
            symbol.textContent = REACTION_SYMBOLS[message.reaction] || '♥';
            const meta = document.createElement('span');
            meta.className = 'thread-reaction-meta';
            meta.textContent = message.placeName || 'Circle';
            const when = document.createElement('span');
            when.textContent = formatDotDate(message.ts || message.createdAt);
            meta.appendChild(when);
            bubble.append(symbol, meta);
        } else {
            bubble.textContent = message.text || '';
        }
        box.appendChild(bubble);
    }
    if (empty) empty.style.display = thread.length ? 'none' : '';
    box.scrollTop = box.scrollHeight;
}
function openThread(friend) {
    _openThreadFriend = friend;
    const all = loadMessages();
    let changed = false;
    for (const message of all[friend.id] || []) {
        if (message.from !== 'me' && !message.readAt) {
            message.readAt = new Date().toISOString();
            changed = true;
        }
    }
    if (changed) saveLocal('messages', all);
    enqueueSync({ type: 'mark-read', friendId: friend.id });
    refreshSchema2Sync(false);
    document.getElementById('thread-name').textContent = friend.username;
    fillAvatar(document.getElementById('thread-avatar'), friend);
    document.getElementById('messages-screen').classList.add('hidden');
    document.getElementById('thread-screen').classList.remove('hidden');
    renderThread();
}
function closeThread() {
    _openThreadFriend = null;
    document.getElementById('thread-screen').classList.add('hidden');
}
function appendMessage(friendId, message) {
    const all = loadMessages();
    all[friendId] = [...(all[friendId] || []), message];
    saveLocal('messages', all);
    if (_openThreadFriend && _openThreadFriend.id === friendId) renderThread();
    renderMessagesList();
}
document.getElementById('thread-back').addEventListener('click', () => {
    closeThread();
    document.getElementById('messages-screen').classList.remove('hidden');
    renderMessagesList();
});
document.getElementById('thread-composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('thread-input');
    const text = input.value.trim();
    if (!text || !_openThreadFriend) return;
    input.value = '';
    const message = { id: localId(), from: 'me', kind: 'text', text,
        createdAt: new Date().toISOString() };
    appendMessage(_openThreadFriend.id, message);
    enqueueSync({ type: 'message-send', friendId: _openThreadFriend.id, message });
});
document.getElementById('dot-card-message').addEventListener('click', async () => {
    if (!_openDot) return;
    const dot = _openDot;
    closeDotCard();
    const friends = await getFriends();
    const friend = friends.find(f => f.id === dot.friendId)
        || { id: dot.friendId, username: dot.username || 'Friend',
             color: dot.color, avatar_url: dot.avatar_url };
    switchTab('messages');
    openThread(friend);
});
// Dot reactions land in that friend's thread and sync as a
// dot_reactions row plus a kind='reaction' message.
window.addEventListener('mapper:dot-reaction', (e) => {
    const action = e.detail;
    if (!action || !action.friendId || !localUserId()) return;
    const sameDot = (m, reaction = action.reaction) => m.from === 'me'
        && m.kind === 'reaction' && m.reaction === reaction
        && Math.abs(m.lat - action.lat) < 1e-9
        && Math.abs(m.lng - action.lng) < 1e-9
        && (m.ts || null) === (action.ts || null);
    if (action.active) {
        if (action.reaction !== 'like') {
            // one non-like reaction per dot: clear the previous one
            const all = loadMessages();
            const thread = all[action.friendId] || [];
            const others = thread.filter(m => m.from === 'me'
                && m.kind === 'reaction' && m.reaction !== 'like'
                && m.reaction !== action.reaction
                && Math.abs(m.lat - action.lat) < 1e-9
                && Math.abs(m.lng - action.lng) < 1e-9
                && (m.ts || null) === (action.ts || null));
            if (others.length) {
                all[action.friendId] = thread.filter(m => !others.includes(m));
                saveLocal('messages', all);
                for (const old of others) {
                    enqueueSync({ type: 'dot-reaction',
                        friendId: action.friendId, lat: action.lat,
                        lng: action.lng, ts: action.ts || null,
                        reaction: old.reaction, active: false, message: old });
                }
            }
        }
        let message = (loadMessages()[action.friendId] || []).find(m => sameDot(m));
        if (!message) {
            message = { id: localId(), from: 'me', kind: 'reaction',
                reaction: action.reaction,
                placeName: formatCoords(action.lat, action.lng),
                lat: action.lat, lng: action.lng, ts: action.ts || null,
                createdAt: new Date().toISOString() };
            appendMessage(action.friendId, message);
        }
        enqueueSync({ type: 'dot-reaction', friendId: action.friendId,
            lat: action.lat, lng: action.lng, ts: action.ts || null,
            reaction: action.reaction, active: true, message });
    } else {
        const all = loadMessages();
        const thread = all[action.friendId] || [];
        const message = thread.find(m => sameDot(m)) || null;
        if (message) {
            all[action.friendId] = thread.filter(m => m !== message);
            saveLocal('messages', all);
            if (_openThreadFriend && _openThreadFriend.id === action.friendId) renderThread();
            renderMessagesList();
        }
        enqueueSync({ type: 'dot-reaction', friendId: action.friendId,
            lat: action.lat, lng: action.lng, ts: action.ts || null,
            reaction: action.reaction, active: false, message });
    }
});

// ---- tab bar ----------------------------------------------------------
let _activeTab = 'map';
function switchTab(tab) {
    if (tab !== 'map' && !currentProfile) { window.openMapperAuth(false); return; }
    _activeTab = tab;
    document.querySelectorAll('.tab-bar-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
        btn.setAttribute('aria-pressed', btn.dataset.tab === tab ? 'true' : 'false');
    });
    document.getElementById('feed-screen').classList.toggle('hidden', tab !== 'feed');
    document.getElementById('messages-screen').classList.toggle('hidden', tab !== 'messages');
    if (tab !== 'messages') closeThread();
    if (tab === 'feed') { renderFeed(); refreshSchema2Sync(false); }
    if (tab === 'messages') { renderMessagesList(); refreshSchema2Sync(false); }
    if (tab === 'map' && tracker && tracker.map) {
        setTimeout(() => tracker.map.invalidateSize(), 60);
    }
}
document.querySelectorAll('.tab-bar-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

function refreshLocalSurfaces() {
    _friendsCache = { userId: null, list: null, promise: null };
    _remoteGames = [];
    _lobbyViewId = null;
    _seenRemoteGameIds.clear();
    closeNoteEditor();
    closeNoteView();
    closeFeedSharePreview();
    closeThread();
    if (!currentProfile && _activeTab !== 'map') switchTab('map');
    if (!currentProfile) stopGame();
    renderSkinPicker();
    renderGamesPanel();
    renderNoteMarkers();
    renderFeed();
    renderMessagesList();
    if (currentProfile) initSchema2Sync();
    else setSyncStatus('');
}

// ---- dot skins, invites, games (schema-v2 wired) --------------------
// Server is truth once fetched: perk_unlocks decides unlocks (granted
// only by redeem_invite()), profiles.dot_skin is the selected skin,
// invites lists own codes/status, game_* rows carry multiplayer.
// localStorage stays as cache + offline fallback: before the first
// successful perk fetch (offline, or schema-v2 not run yet) the old
// local invite-count proxy still unlocks, and game best scores /
// finished sessions stay cached. Once server perks are known the
// proxy never adds unlocks again — a local-only unlock does not
// become a server perk (RLS: clients cannot insert perk_unlocks).
const PERKS = [
    { id: 'skin_plain', kind: 'skin', skin: 'plain', name: 'Plain', invites: 0 },
    { id: 'skin_glow', kind: 'skin', skin: 'glow', name: 'Glowing', invites: 1 },
    { id: 'skin_ring', kind: 'skin', skin: 'ring', name: 'Ring pulse', invites: 2 },
    { id: 'skin_sparkle', kind: 'skin', skin: 'sparkle', name: 'Sparkle', invites: 3 },
    { id: 'skin_flaming', kind: 'skin', skin: 'flaming', name: 'Flaming', invites: 5 },
    { id: 'game_capture_dots', kind: 'game', game: 'capture', name: 'Capture dots', invites: 0 },
    { id: 'game_cover_area', kind: 'game', game: 'cover', name: 'Cover area', invites: 3 },
];
const LOCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const SKIN_IDS = PERKS.filter(p => p.kind === 'skin').map(p => p.skin);
function validSkin(skin) { return SKIN_IDS.includes(skin) ? skin : 'plain'; }

function loadPerks() {
    const raw = loadLocal('perks', null);
    const state = (raw && typeof raw === 'object') ? raw : {};
    return {
        inviteActions: Number.isFinite(state.inviteActions) ? state.inviteActions : 0,
        friendsSeen: Number.isFinite(state.friendsSeen) ? state.friendsSeen : 0,
        unlocked: Array.isArray(state.unlocked) ? state.unlocked.filter(id => typeof id === 'string') : [],
        skin: validSkin(state.skin),
        // null until the first successful server fetch; then the
        // cached server truth (works offline, proxy no longer counts)
        serverUnlocked: Array.isArray(state.serverUnlocked)
            ? state.serverUnlocked.filter(id => typeof id === 'string') : null,
        acceptedInvites: Number.isFinite(state.acceptedInvites)
            ? state.acceptedInvites : null,
        invites: Array.isArray(state.invites)
            ? state.invites.filter(i => i && i.code) : [],
    };
}
function savePerks(state) { saveLocal('perks', state); }
function serverPerksKnown(state = loadPerks()) { return state.serverUnlocked !== null; }
function inviteCount(state = loadPerks()) {
    if (serverPerksKnown(state) && state.acceptedInvites !== null) {
        return state.acceptedInvites;
    }
    return state.inviteActions + state.friendsSeen;
}
// Server mode: always-on perks + perk_unlocks rows, nothing else.
// Fallback mode (never fetched): fold the proxy count into the
// stored unlock list (unlocks never regress). Returns
// { state, unlocked:Set, newly:[perk] } (newly only in fallback).
function computeUnlocks() {
    const state = loadPerks();
    if (serverPerksKnown(state)) {
        const unlocked = new Set(state.serverUnlocked);
        for (const perk of PERKS) if (perk.invites === 0) unlocked.add(perk.id);
        return { state, unlocked, newly: [] };
    }
    const count = inviteCount(state);
    const unlocked = new Set(state.unlocked);
    const newly = [];
    for (const perk of PERKS) {
        if (count >= perk.invites && !unlocked.has(perk.id)) {
            unlocked.add(perk.id);
            newly.push(perk);
        }
    }
    if (newly.length) {
        state.unlocked = [...unlocked];
        savePerks(state);
    }
    return { state, unlocked, newly };
}
function isPerkUnlocked(perkId) {
    return computeUnlocks().unlocked.has(perkId);
}
function currentSkin() {
    if (!localUserId()) return 'plain';
    const { state, unlocked } = computeUnlocks();
    const perk = PERKS.find(p => p.kind === 'skin' && p.skin === state.skin);
    return (perk && unlocked.has(perk.id)) ? state.skin : 'plain';
}
function applySkinToMap() {
    if (tracker) {
        tracker.updateMask();
        if (currentProfile) tracker.setMarkerProfile(currentProfile);
    }
}
function selectSkin(skin) {
    const perk = PERKS.find(p => p.kind === 'skin' && p.skin === skin);
    if (!perk || !isPerkUnlocked(perk.id)) return false;
    const state = loadPerks();
    state.skin = skin;
    savePerks(state);
    if (currentProfile) currentProfile.dot_skin = skin;
    if (syncMe()) enqueueSync({ type: 'skin-update', skin });
    applySkinToMap();
    renderSkinPicker();
    return true;
}
// One completed invite/share action. In server mode unlocks wait for
// acceptance, so this only feeds the offline-proxy fallback.
function recordInviteAction() {
    if (!localUserId()) return [];
    const state = loadPerks();
    if (serverPerksKnown(state)) return [];
    state.inviteActions += 1;
    savePerks(state);
    const { newly } = computeUnlocks();
    renderSkinPicker();
    renderGamesPanel();
    return newly.map(p => p.name);
}
// Friends count is half the proxy; only while server perks are unknown.
function refreshFriendsCount() {
    if (!currentProfile || serverPerksKnown()) return;
    getFriends().then(friends => {
        const state = loadPerks();
        if (serverPerksKnown(state)) return;
        if (friends.length > state.friendsSeen) {
            state.friendsSeen = friends.length;
            savePerks(state);
            computeUnlocks();
            renderSkinPicker();
            renderGamesPanel();
        }
    }).catch(() => { /* offline: keep the last known count */ });
}

// ---- invites ---------------------------------------------------------
function generateInviteCode() {
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(8);
    if (crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
    return [...bytes].map(b => alphabet[b % alphabet.length]).join('');
}
// Creates the invites row (queued when offline / schema missing, so
// the shared code still lands) and caches it for the invite list.
async function createInvite() {
    const me = syncMe();
    if (!me) return null;
    const invite = { id: localId(), code: generateInviteCode(),
        status: 'pending', createdAt: new Date().toISOString(), synced: false };
    const state = loadPerks();
    state.invites = [invite, ...state.invites].slice(0, 50);
    savePerks(state);
    enqueueSync({ type: 'invite-create', invite: { id: invite.id, code: invite.code } });
    renderInvites();
    return invite;
}
async function pushInvite(invite) {
    const me = syncMe();
    try {
        const { error } = await sb.from('invites').upsert(
            { id: invite.id, inviter_id: me, code: invite.code, status: 'pending' },
            { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw syncError(error);
    } catch (e) {
        // schema not run yet, or the code collided with someone
        // else's: keep the cached invite; fetchPerksSync re-queues
        // unsynced invites once the table answers
        if (isMissingTableError(e) || e.code === '23505') return;
        throw e;
    }
    const state = loadPerks();
    const cached = state.invites.find(i => i.id === invite.id);
    if (cached && !cached.synced) { cached.synced = true; savePerks(state); }
}
async function pushSkin(skin) {
    const me = syncMe();
    try {
        checkSync(await sb.from('profiles')
            .update({ dot_skin: validSkin(skin) }).eq('id', me));
    } catch (e) {
        // dot_skin column not there yet: selection stays local and
        // the fetch-time reconcile uploads it once the column exists
        if (isMissingTableError(e)) return;
        throw e;
    }
    if (currentProfile && currentProfile.id === me) currentProfile.dot_skin = skin;
}

let _redeemInFlight = null;
async function redeemPendingInvite() {
    const me = syncMe();
    if (!me) return false;
    let code = null;
    try { code = localStorage.getItem('mapper-pending-invite'); } catch (e) {}
    if (!code) return false;
    code = code.trim().toUpperCase();
    const clear = () => {
        try { localStorage.removeItem('mapper-pending-invite'); } catch (e) {}
    };
    // own link: never redeem (the RPC would refuse anyway)
    if (loadPerks().invites.some(i => i.code === code)) { clear(); return false; }
    if (_redeemInFlight) return _redeemInFlight;
    _redeemInFlight = (async () => {
        let data, error;
        try {
            ({ data, error } = await sb.rpc('redeem_invite', { p_code: code }));
        } catch (e) { error = e; }
        if (error) {
            // offline / schema not run: keep the code for next load
            console.warn('Invite redeem deferred', error.message || error);
            return false;
        }
        clear();
        if (data) {
            showFriendToast('Invite accepted');
            await fetchPerksSync();
            return true;
        }
        showFriendToast('Invite code not valid or already used');
        return false;
    })();
    try { return await _redeemInFlight; }
    finally { _redeemInFlight = null; }
}

// Fetch perk_unlocks + own invites + profiles.dot_skin and reconcile.
// Any failure keeps the cache/fallback exactly as it was.
let _perksFetchInFlight = null;
async function fetchPerksSync() {
    const me = syncMe();
    if (!me) return false;
    if (_perksFetchInFlight) return _perksFetchInFlight;
    _perksFetchInFlight = (async () => {
        let perkRows, inviteRows, profileRow;
        try {
            const [perksRes, invitesRes, profileRes] = await Promise.all([
                sb.from('perk_unlocks').select('perk').eq('user_id', me),
                sb.from('invites').select('*').eq('inviter_id', me)
                    .order('created_at', { ascending: false }).limit(50),
                sb.from('profiles').select('dot_skin').eq('id', me).single(),
            ]);
            perkRows = checkSync(perksRes) || [];
            inviteRows = checkSync(invitesRes) || [];
            profileRow = checkSync(profileRes) || {};
        } catch (e) {
            console.warn('Perks load failed, keeping saved copy', e);
            return false;
        }
        if (syncMe() !== me) return false;
        const state = loadPerks();
        const previous = state.serverUnlocked;
        state.serverUnlocked = (Array.isArray(perkRows) ? perkRows : [])
            .map(r => r.perk).filter(p => typeof p === 'string');
        const serverInvites = (Array.isArray(inviteRows) ? inviteRows : []).map(r => ({
            id: r.id, code: r.code, status: r.status,
            createdAt: r.created_at, acceptedAt: r.accepted_at || null,
            synced: true,
        }));
        state.acceptedInvites = serverInvites
            .filter(i => i.status === 'accepted').length;
        // local invites the server doesn't have yet stay listed and
        // re-queue (created offline / before the schema ran)
        const serverIds = new Set(serverInvites.map(i => i.id));
        const unsynced = state.invites.filter(i => !serverIds.has(i.id)
            && i.status === 'pending');
        state.invites = [...unsynced, ...serverInvites].slice(0, 50);

        // Skin reconcile. A queued local change wins until it pushes.
        // Otherwise the server wins — except migration: server still
        // plain + a local non-plain skin whose perk the server has
        // granted uploads the local choice. A local skin without the
        // server perk does not upload and reverts to the server value.
        const pendingSkin = loadSyncQueue().some(o => o.type === 'skin-update');
        const serverSkin = validSkin(profileRow.dot_skin);
        const skinBefore = currentSkin();
        if (!pendingSkin) {
            const localPerk = PERKS.find(p => p.kind === 'skin' && p.skin === state.skin);
            if (serverSkin === 'plain' && state.skin !== 'plain' && localPerk
                    && state.serverUnlocked.includes(localPerk.id)) {
                enqueueSync({ type: 'skin-update', skin: state.skin });
            } else {
                state.skin = serverSkin;
            }
        }
        savePerks(state);
        if (currentProfile && currentProfile.id === me) {
            currentProfile.dot_skin = state.skin;
        }
        for (const invite of unsynced) {
            enqueueSync({ type: 'invite-create',
                invite: { id: invite.id, code: invite.code } });
        }
        if (previous !== null) {
            const gained = PERKS.filter(p => state.serverUnlocked.includes(p.id)
                && !previous.includes(p.id));
            if (gained.length) {
                showFriendToast(`Unlocked: ${gained.map(p => p.name).join(', ')}`);
            }
        }
        renderSkinPicker();
        renderGamesPanel();
        if (currentSkin() !== skinBefore) applySkinToMap();
        return true;
    })();
    try { return await _perksFetchInFlight; }
    finally { _perksFetchInFlight = null; }
}

function renderInvites() {
    const invites = loadPerks().invites.slice(0, 5);
    document.querySelectorAll('.invite-list').forEach(list => {
        list.innerHTML = '';
        list.classList.toggle('hidden', !invites.length);
        for (const invite of invites) {
            const row = document.createElement('div');
            row.className = 'invite-list-row';
            const code = document.createElement('span');
            code.className = 'invite-list-code';
            code.textContent = invite.code;
            const status = document.createElement('span');
            status.className = 'invite-list-status';
            status.textContent = invite.status === 'accepted' ? 'Accepted'
                : invite.status === 'expired' ? 'Expired' : 'Pending';
            row.append(code, status);
            list.appendChild(row);
        }
    });
}

async function inviteFromPanel(statusEl) {
    const newly = await shareThroughMessages(statusEl);
    if (newly.length && statusEl) {
        statusEl.textContent = `Unlocked: ${newly.join(', ')}`;
    }
    renderSkinPicker();
    renderGamesPanel();
}

function renderSkinPicker() {
    const picker = document.getElementById('skin-picker');
    if (!picker) return;
    const { state, unlocked } = computeUnlocks();
    const countEl = document.getElementById('skin-invite-count');
    if (countEl) countEl.textContent = String(inviteCount(state));
    const color = /^#[0-9a-f]{6}$/i.test(currentProfile?.color || '')
        ? currentProfile.color : '#1d6a43';
    const selected = currentSkin();
    picker.innerHTML = '';
    for (const perk of PERKS.filter(p => p.kind === 'skin')) {
        const isUnlocked = unlocked.has(perk.id);
        const isSelected = selected === perk.skin;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'skin-option' + (isSelected ? ' selected' : '') +
            (isUnlocked ? '' : ' locked');
        btn.dataset.skin = perk.skin;
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        if (!isUnlocked) btn.disabled = true;
        const stateLabel = isSelected ? 'Selected'
            : isUnlocked ? 'Unlocked'
            : `${perk.invites} invite${perk.invites === 1 ? '' : 's'}`;
        btn.innerHTML =
            `<span class="skin-preview skin-${perk.skin}${isDarkColor(color) ? ' is-dark' : ''}" style="--pointer-color:${color}" aria-hidden="true">` +
            '<span class="location-pointer-pulse"></span>' +
            `<span class="location-pointer-face" style="background:${color}"><span class="skin-preview-dot"></span></span></span>` +
            `<span class="skin-option-name">${perk.name}</span>` +
            `<span class="skin-option-state">${isUnlocked ? '' : LOCK_SVG}${stateLabel}</span>`;
        btn.addEventListener('click', () => selectSkin(perk.skin));
        picker.appendChild(btn);
    }
    renderInvites();
    refreshFriendsCount();
}
document.getElementById('skin-invite-btn').addEventListener('click', () =>
    inviteFromPanel(document.getElementById('skin-status')));

// Skin effect over my own uncovered circles. pts is the fog redraw's
// already culled + decimated flat [x, y, ...] list, so this is a few
// batched paths over a capped stride of it — never per-point gradients
// or shadows. Skipped when circles are tiny on screen (far zoom-out),
// where the pointer still carries the skin. Static between redraws,
// so prefers-reduced-motion needs nothing extra here.
function drawSkinCircles(ctx, pts, radius, rgb) {
    const skin = currentSkin();
    if (skin === 'plain' || radius < 3 || !pts.length) return;
    // Thin again for the effect: uncovered circles overlap heavily, so
    // rimming every one turns into scribble. One effect circle per
    // ~radius-sized cell keeps the look and caps the path size.
    const cell = Math.max(24, radius * 0.85);
    const seen = new Set();
    const effect = [];
    for (let i = 0; i < pts.length && effect.length < 5200; i += 2) {
        const key = Math.floor(pts[i] / cell) * 100000 + Math.floor(pts[i + 1] / cell);
        if (seen.has(key)) continue;
        seen.add(key);
        effect.push(pts[i], pts[i + 1]);
    }
    const total = effect.length / 2;
    const batchedCircles = (r) => {
        ctx.beginPath();
        for (let i = 0; i < total; i++) {
            const x = effect[i * 2], y = effect[i * 2 + 1];
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
        }
    };
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    if (skin === 'glow') {
        ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.1)`;
        batchedCircles(radius * 1.18);
        ctx.fill();
        ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.38)`;
        ctx.lineWidth = Math.max(1.2, radius * 0.045);
        batchedCircles(radius * 0.99);
        ctx.stroke();
    } else if (skin === 'ring') {
        ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.5)`;
        ctx.lineWidth = Math.max(1.2, radius * 0.045);
        batchedCircles(radius * 1.1);
        ctx.stroke();
        ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`;
        batchedCircles(radius * 0.8);
        ctx.stroke();
    } else if (skin === 'flaming') {
        ctx.fillStyle = 'rgba(255, 110, 0, 0.08)';
        batchedCircles(radius * 1.12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(232, 93, 4, 0.5)';
        ctx.lineWidth = Math.max(1.5, radius * 0.055);
        batchedCircles(radius * 1.02);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 190, 60, 0.55)';
        ctx.lineWidth = Math.max(1, radius * 0.035);
        batchedCircles(radius * 0.88);
        ctx.stroke();
    } else if (skin === 'sparkle') {
        ctx.strokeStyle = 'rgba(245, 185, 33, 0.32)';
        ctx.lineWidth = Math.max(1, radius * 0.04);
        batchedCircles(radius * 1.02);
        ctx.stroke();
        // 4-point stars on a capped subset, offset by a hash of the
        // screen position so they sit still between redraws at rest.
        const starStride = Math.max(1, Math.ceil(total / 160));
        const size = Math.min(7.5, Math.max(3, radius * 0.16));
        ctx.fillStyle = 'rgba(255, 214, 90, 0.85)';
        ctx.beginPath();
        for (let i = 0; i < total; i += starStride) {
            const h = Math.abs(Math.sin(effect[i * 2] * 12.9898 + effect[i * 2 + 1] * 78.233) * 43758.5453) % 1;
            const x = effect[i * 2] + (h - 0.5) * radius * 0.9;
            const y = effect[i * 2 + 1] - radius * 0.35 - h * radius * 0.4;
            const s = size * (0.7 + h * 0.6);
            const w = s * 0.28;
            ctx.moveTo(x, y - s);
            ctx.lineTo(x + w, y - w);
            ctx.lineTo(x + s, y);
            ctx.lineTo(x + w, y + w);
            ctx.lineTo(x, y + s);
            ctx.lineTo(x - w, y + w);
            ctx.lineTo(x - s, y);
            ctx.lineTo(x - w, y - w);
            ctx.closePath();
        }
        ctx.fill();
    }
    ctx.restore();
}

// ---- games ------------------------------------------------------------
// Async multiplayer on game_sessions / game_participants /
// game_captures. Host creates a lobby (friends see it and join),
// host starts: settings.windowEndsAt is the shared play window and
// everyone plays on their own GPS within it. Captures/trail points
// insert as game_captures, scores update game_participants, the
// leaderboard reads participants back. Solo is a lobby of one.
// Offline, every write queues in the sync queue in order and the
// local best scores / finished sessions stay as the cache.
const CAPTURE_RADIUS_M = 75;
const CAPTURE_TARGETS = 5;
const COVER_CIRCLE_M = 100;
let gameState = null;
let _remoteGames = []; // lobby/active sessions visible to me, w/ participants
let _lobbyViewId = null; // session shown in the lobby section
let _gamesPollTimer = null;
let _gamesFetchInFlight = null;
const _seenRemoteGameIds = new Set();

function loadGames() {
    const raw = loadLocal('games', null);
    const state = (raw && typeof raw === 'object') ? raw : {};
    const best = (state.best && typeof state.best === 'object') ? state.best : {};
    return {
        best: {
            capture: Number.isFinite(best.capture) ? best.capture : 0,
            cover: (best.cover && typeof best.cover === 'object') ? best.cover : {},
        },
        sessions: Array.isArray(state.sessions) ? state.sessions : [],
        lobby: (state.lobby && state.lobby.id) ? state.lobby : null,
    };
}
function saveGames(state) { saveLocal('games', state); }
function gameTypeLabel(gameType) {
    return gameType === 'cover_area' ? 'Cover area' : 'Capture dots';
}
function sessionShape(row, participants, names) {
    return {
        id: row.id, hostId: row.host_id,
        hostName: (names && names[row.host_id]) || 'Friend',
        gameType: row.game_type, status: row.status,
        settings: (row.settings && typeof row.settings === 'object') ? row.settings : {},
        createdAt: row.created_at, startedAt: row.started_at || null,
        endedAt: row.ended_at || null,
        participants: (participants || []).map(p => ({
            userId: p.user_id,
            username: (names && names[p.user_id])
                || (p.user_id === syncMe() ? 'You' : 'Friend'),
            score: Number(p.score) || 0,
        })),
    };
}
function findGameSession(id) {
    return _remoteGames.find(g => g.id === id)
        || (loadGames().lobby && loadGames().lobby.id === id
            ? loadGames().lobby : null);
}
function myParticipant(session) {
    const me = syncMe();
    return (session.participants || []).find(p => p.userId === me) || null;
}

async function pushGameSession(session) {
    const me = syncMe();
    try {
        checkSync(await sb.from('game_sessions').upsert({
            id: session.id, host_id: me, game_type: session.gameType,
            status: session.status, settings: session.settings || {},
            started_at: session.startedAt || null,
            ended_at: session.endedAt || null,
        }, { onConflict: 'id' }));
        return true;
    } catch (e) {
        if (isMissingTableError(e)) return false; // local-only until schema runs
        throw e;
    }
}
async function pushGameParticipant(op) {
    const me = syncMe();
    try {
        checkSync(await sb.from('game_participants').upsert({
            session_id: op.sessionId, user_id: me, score: op.score || 0,
        }, { onConflict: 'session_id,user_id' }));
        return true;
    } catch (e) {
        if (isMissingTableError(e)) return false;
        throw e;
    }
}
async function pushGameParticipantDelete(sessionId) {
    const me = syncMe();
    try {
        checkSync(await sb.from('game_participants').delete()
            .eq('session_id', sessionId).eq('user_id', me));
        return true;
    } catch (e) {
        if (isMissingTableError(e)) return false;
        throw e;
    }
}
async function pushGameCapture(capture) {
    const me = syncMe();
    try {
        checkSync(await sb.from('game_captures').upsert({
            id: capture.id, session_id: capture.sessionId, user_id: me,
            lat: capture.lat, lng: capture.lng,
            points: capture.points || 0,
            metadata: capture.metadata || {},
            captured_at: capture.ts || new Date().toISOString(),
        }, { onConflict: 'id', ignoreDuplicates: true }));
        return true;
    } catch (e) {
        if (isMissingTableError(e)) return false;
        throw e;
    }
}
function queueGameCapture(capture) {
    if (!gameState || !gameState.sessionId) return;
    enqueueSync({ type: 'game-capture',
        capture: { ...capture, sessionId: gameState.sessionId } });
}
function queueGameScore(force) {
    if (!gameState || !gameState.sessionId) return;
    const now = Date.now();
    if (!force && gameState.lastScorePush
            && now - gameState.lastScorePush < 5000) return;
    gameState.lastScorePush = now;
    enqueueSync({ type: 'game-participant',
        sessionId: gameState.sessionId, score: gameState.score });
}

// Lobby/active sessions RLS lets me see: mine, ones I joined, and
// friends' lobbies. (Friends' active games I'm not in stay hidden —
// join during the lobby.) Cached for the offline panel.
async function fetchGamesSync() {
    const me = syncMe();
    if (!me) return false;
    if (_gamesFetchInFlight) return _gamesFetchInFlight;
    _gamesFetchInFlight = (async () => {
        let sessionRows, participantRows, profileRows;
        try {
            sessionRows = checkSync(await sb.from('game_sessions').select('*')
                .in('status', ['lobby', 'active'])
                .order('created_at', { ascending: false }).limit(50)) || [];
            const ids = (Array.isArray(sessionRows) ? sessionRows : []).map(r => r.id);
            participantRows = ids.length ? (checkSync(await sb
                .from('game_participants').select('*').in('session_id', ids)) || []) : [];
            const profileIds = new Set([me]);
            for (const r of Array.isArray(sessionRows) ? sessionRows : []) profileIds.add(r.host_id);
            for (const r of Array.isArray(participantRows) ? participantRows : []) profileIds.add(r.user_id);
            profileRows = checkSync(await sb.from('profiles')
                .select('id, username').in('id', [...profileIds])) || [];
        } catch (e) {
            console.warn('Games load failed, keeping saved copy', e);
            const cached = loadLocal('games-remote', null);
            if (Array.isArray(cached) && !_remoteGames.length) _remoteGames = cached;
            return false;
        }
        if (syncMe() !== me) return false;
        const names = {};
        for (const p of Array.isArray(profileRows) ? profileRows : []) {
            if (p && p.id) names[p.id] = p.id === me ? 'You' : (p.username || 'Friend');
        }
        const bySession = {};
        for (const row of Array.isArray(participantRows) ? participantRows : []) {
            (bySession[row.session_id] = bySession[row.session_id] || []).push(row);
        }
        _remoteGames = (Array.isArray(sessionRows) ? sessionRows : [])
            .map(row => sessionShape(row, bySession[row.id], names));
        saveLocal('games-remote', _remoteGames);

        const remoteIds = new Set(_remoteGames.map(g => g.id));
        // A lobby I was watching vanished: host cancelled/finished it.
        if (_lobbyViewId && _seenRemoteGameIds.has(_lobbyViewId)
                && !remoteIds.has(_lobbyViewId) && !gameState) {
            _lobbyViewId = null;
        }
        // Host finished the game I'm playing: wrap up with my score.
        if (gameState && gameState.sessionId && !gameState.isHost
                && _seenRemoteGameIds.has(gameState.sessionId)
                && !remoteIds.has(gameState.sessionId)) {
            finishGame();
            return true;
        }
        for (const id of remoteIds) _seenRemoteGameIds.add(id);

        if (gameState && gameState.sessionId) {
            const live = _remoteGames.find(g => g.id === gameState.sessionId);
            if (live) gameState.participants = live.participants;
        }
        // Joined lobby just went active: start playing in the window.
        if (_lobbyViewId && !gameState) {
            const lobby = _remoteGames.find(g => g.id === _lobbyViewId);
            if (lobby && lobby.status === 'active' && myParticipant(lobby)) {
                _lobbyViewId = null;
                beginPlay(lobby);
                return true;
            }
        }
        renderGamesPanel();
        return true;
    })();
    try { return await _gamesFetchInFlight; }
    finally { _gamesFetchInFlight = null; }
}
function ensureGamesPolling() {
    if (_gamesPollTimer) return;
    _gamesPollTimer = setInterval(() => {
        const panelOpen = !document.getElementById('games-panel')
            .classList.contains('hidden');
        if (!currentProfile || (!panelOpen && !gameState && !_lobbyViewId)) {
            clearInterval(_gamesPollTimer);
            _gamesPollTimer = null;
            return;
        }
        if (!document.hidden) fetchGamesSync();
    }, 5000);
}

function openGamesPanel() {
    if (!currentProfile) { window.openMapperAuth(false); return; }
    closePlacesPanel();
    document.getElementById('games-panel').classList.remove('hidden');
    renderGamesPanel();
    fetchGamesSync();
    fetchPerksSync();
    ensureGamesPolling();
}
function closeGamesPanel() {
    const panel = document.getElementById('games-panel');
    if (panel) panel.classList.add('hidden');
}
document.getElementById('games-btn').addEventListener('click', openGamesPanel);
document.getElementById('games-close').addEventListener('click', closeGamesPanel);
document.getElementById('games-invite-btn').addEventListener('click', () =>
    inviteFromPanel(document.getElementById('games-status')));

function segmentedValue(id, attr) {
    const active = document.querySelector(`#${id} button.active`);
    return active ? active.dataset[attr] : null;
}
function wireSegmented(id, onChange) {
    const el = document.getElementById(id);
    if (!el) return;
    el.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
            el.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
            if (onChange) onChange();
        });
    });
}
wireSegmented('capture-time');
wireSegmented('cover-size', renderGamesPanel);
wireSegmented('cover-time');
wireSegmented('cover-centre');

function renderGamesPanel() {
    const panel = document.getElementById('games-panel');
    if (!panel) return;
    const { state, unlocked } = computeUnlocks();
    const countEl = document.getElementById('games-invite-count');
    if (countEl) countEl.textContent = String(inviteCount(state));
    const games = loadGames();
    document.getElementById('capture-best').textContent = String(games.best.capture);
    const radius = segmentedValue('cover-size', 'radius') || '1000';
    const coverBest = games.best.cover[radius];
    document.getElementById('cover-best').textContent =
        `${Number.isFinite(coverBest) ? coverBest : 0}%`;
    for (const perk of PERKS.filter(p => p.kind === 'game')) {
        const btn = document.getElementById(`${perk.game}-start`);
        if (!btn) continue;
        if (unlocked.has(perk.id)) {
            btn.disabled = false;
            btn.textContent = 'Host game';
        } else {
            btn.disabled = true;
            btn.innerHTML = `${LOCK_SVG}${perk.invites} invites`;
        }
    }
    renderInvites();
    renderGameLobby();
    renderFriendGames();
    refreshFriendsCount();
}

function visibleGameSessions() {
    const sessions = [..._remoteGames];
    const lobby = loadGames().lobby;
    if (lobby && !sessions.some(g => g.id === lobby.id)) sessions.unshift(lobby);
    return sessions;
}
function renderFriendGames() {
    const list = document.getElementById('friend-games-list');
    const empty = document.getElementById('friend-games-empty');
    if (!list) return;
    const me = syncMe();
    const sessions = visibleGameSessions();
    list.innerHTML = '';
    if (empty) empty.classList.toggle('hidden', sessions.length > 0);
    for (const session of sessions) {
        const row = document.createElement('div');
        row.className = 'friend-game-row';
        row.dataset.sessionId = session.id;
        const info = document.createElement('span');
        info.className = 'friend-game-info';
        const players = (session.participants || []).length;
        info.textContent = `${gameTypeLabel(session.gameType)} · `
            + `${session.hostId === me ? 'You' : session.hostName} · `
            + `${session.status === 'lobby' ? 'Lobby' : 'Playing'} · `
            + `${players} player${players === 1 ? '' : 's'}`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'friend-game-btn';
        const mine = !!myParticipant(session) || session.hostId === me;
        if (gameState && gameState.sessionId === session.id) {
            btn.textContent = 'Playing';
            btn.disabled = true;
        } else if (session.status === 'lobby' && !mine) {
            btn.textContent = 'Join';
            btn.addEventListener('click', () => joinGame(session));
        } else if (session.status === 'active' && mine) {
            btn.textContent = 'Play';
            btn.addEventListener('click', () => beginPlay(session));
        } else {
            btn.textContent = 'View';
            btn.addEventListener('click', () => {
                _lobbyViewId = session.id;
                renderGamesPanel();
                ensureGamesPolling();
            });
        }
        row.append(info, btn);
        list.appendChild(row);
    }
}
function renderGameLobby() {
    const section = document.getElementById('game-lobby');
    if (!section) return;
    const session = _lobbyViewId ? findGameSession(_lobbyViewId) : null;
    section.classList.toggle('hidden', !session);
    if (!session) {
        document.getElementById('game-lobby-players').innerHTML = '';
        return;
    }
    const me = syncMe();
    const isHost = session.hostId === me;
    document.getElementById('game-lobby-title').textContent =
        `${gameTypeLabel(session.gameType)} ${session.status === 'lobby' ? 'lobby' : ''}`.trim();
    const list = document.getElementById('game-lobby-players');
    list.innerHTML = '';
    const suffix = session.gameType === 'cover_area' ? '%' : '';
    const players = [...(session.participants || [])]
        .sort((a, b) => b.score - a.score);
    if (!players.length && isHost) {
        players.push({ userId: me, username: 'You', score: 0 });
    }
    for (const player of players) {
        const row = document.createElement('div');
        row.className = 'game-score-row' + (player.userId === me ? ' me' : '');
        const name = document.createElement('span');
        name.textContent = player.username
            + (player.userId === session.hostId ? ' (host)' : '');
        const score = document.createElement('span');
        score.textContent = `${player.score}${suffix}`;
        row.append(name, score);
        list.appendChild(row);
    }
    const startBtn = document.getElementById('game-lobby-start');
    const cancelBtn = document.getElementById('game-lobby-cancel');
    const leaveBtn = document.getElementById('game-lobby-leave');
    const playBtn = document.getElementById('game-lobby-play');
    const waiting = document.getElementById('game-lobby-waiting');
    startBtn.classList.toggle('hidden', !(isHost && session.status === 'lobby'));
    cancelBtn.classList.toggle('hidden', !(isHost && session.status === 'lobby'));
    leaveBtn.classList.toggle('hidden', isHost || session.status !== 'lobby');
    playBtn.classList.toggle('hidden', session.status !== 'active' || !!gameState);
    waiting.classList.toggle('hidden', isHost || session.status !== 'lobby');
}
document.getElementById('game-lobby-start').addEventListener('click', () => {
    const session = _lobbyViewId && findGameSession(_lobbyViewId);
    if (session) startLobbyGame(session);
});
document.getElementById('game-lobby-cancel').addEventListener('click', () => {
    const session = _lobbyViewId && findGameSession(_lobbyViewId);
    if (session) cancelLobby(session);
});
document.getElementById('game-lobby-leave').addEventListener('click', () => {
    const session = _lobbyViewId && findGameSession(_lobbyViewId);
    if (session) leaveLobby(session);
});
document.getElementById('game-lobby-play').addEventListener('click', () => {
    const session = _lobbyViewId && findGameSession(_lobbyViewId);
    if (session) { _lobbyViewId = null; beginPlay(session); }
});

// ---- lobby lifecycle ---------------------------------------------------
function createLobby(gameType, settings) {
    const me = syncMe();
    if (!me || !tracker || !tracker.map) return null;
    const session = {
        id: localId(), hostId: me, hostName: 'You', gameType,
        status: 'lobby', settings,
        createdAt: new Date().toISOString(), startedAt: null, endedAt: null,
        participants: [{ userId: me, username: 'You', score: 0 }],
    };
    enqueueSync({ type: 'game-session', session });
    enqueueSync({ type: 'game-participant', sessionId: session.id, score: 0 });
    const games = loadGames();
    games.lobby = session;
    saveGames(games);
    _lobbyViewId = session.id;
    document.getElementById('game-results').classList.add('hidden');
    document.getElementById('games-list').classList.remove('hidden');
    renderGamesPanel();
    ensureGamesPolling();
    setTimeout(() => fetchGamesSync(), 900);
    return session;
}
function startLobbyGame(session) {
    const me = syncMe();
    if (!me || session.hostId !== me || session.status !== 'lobby') return;
    const settings = { ...session.settings };
    if (session.gameType === 'cover_area' && settings.centreChoice === 'me') {
        const pos = gamePlayerPos();
        if (pos) settings.centre = { lat: pos.lat, lng: pos.lng };
    }
    const minutes = Number(settings.minutes) || 2;
    settings.windowEndsAt = new Date(Date.now() + minutes * 60000).toISOString();
    const started = { ...session, status: 'active', settings,
        startedAt: new Date().toISOString() };
    enqueueSync({ type: 'game-session', session: started });
    const games = loadGames();
    if (games.lobby && games.lobby.id === session.id) games.lobby = null;
    saveGames(games);
    _lobbyViewId = null;
    _remoteGames = _remoteGames.map(g => g.id === session.id ? started : g);
    beginPlay(started);
}
function joinGame(session) {
    const me = syncMe();
    if (!me) return;
    const existing = myParticipant(session);
    enqueueSync({ type: 'game-participant', sessionId: session.id,
        score: existing ? existing.score : 0 });
    if (!existing) {
        session.participants = [...(session.participants || []),
            { userId: me, username: 'You', score: 0 }];
    }
    _lobbyViewId = session.id;
    renderGamesPanel();
    ensureGamesPolling();
    setTimeout(() => fetchGamesSync(), 900);
    if (session.status === 'active') { _lobbyViewId = null; beginPlay(session); }
}
function leaveLobby(session) {
    enqueueSync({ type: 'game-participant-delete', sessionId: session.id });
    _lobbyViewId = null;
    renderGamesPanel();
    setTimeout(() => fetchGamesSync(), 900);
}
function cancelLobby(session) {
    enqueueSync({ type: 'game-session',
        session: { ...session, status: 'cancelled',
            endedAt: new Date().toISOString() } });
    const games = loadGames();
    if (games.lobby && games.lobby.id === session.id) games.lobby = null;
    saveGames(games);
    _remoteGames = _remoteGames.filter(g => g.id !== session.id);
    _lobbyViewId = null;
    renderGamesPanel();
}

// ---- playing -------------------------------------------------------------
// Real GPS only: the player position is the location marker, fed by
// watchPosition / background fixes (and the hidden Shift+drag debug).
// There is no tap-to-move; capturing means physically going there.
function gamePlayerPos() {
    if (tracker && tracker.currentMarker) return tracker.currentMarker.getLatLng();
    return null;
}
function offsetLatLng(lat, lng, eastM, northM) {
    return {
        lat: lat + northM / 111320,
        lng: lng + eastM / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180))),
    };
}
function gameHudUpdate() {
    if (!gameState) return;
    document.getElementById('game-hud-name').textContent =
        gameState.type === 'capture' ? 'Capture dots' : 'Cover area';
    document.getElementById('game-hud-score').textContent =
        gameState.type === 'capture'
            ? String(gameState.score)
            : `${gameState.coveredPct.toFixed(0)}%`;
    const left = Math.max(0, Math.ceil((gameState.endsAt - Date.now()) / 1000));
    document.getElementById('game-hud-time').textContent =
        `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    document.getElementById('game-hud-hint').textContent = !gamePlayerPos()
        ? 'Waiting for GPS'
        : gameState.type === 'capture' ? 'Go there to capture' : 'Walk to cover';
}
function startGameCommon(state) {
    stopGame();
    gameState = state;
    gameState.layer = L.layerGroup().addTo(tracker.map);
    closeGamesPanel();
    document.getElementById('game-results').classList.add('hidden');
    document.getElementById('games-list').classList.remove('hidden');
    document.getElementById('game-hud').classList.remove('hidden');
    gameHudUpdate();
    gameState.tickTimer = setInterval(gameTick, 250);
    ensureGamesPolling();
}
function cleanupGame() {
    if (!gameState) return;
    clearInterval(gameState.tickTimer);
    if (tracker && tracker.map && gameState.layer) tracker.map.removeLayer(gameState.layer);
    gameState = null;
    document.getElementById('game-hud').classList.add('hidden');
}
function stopGame() { cleanupGame(); }
document.getElementById('game-hud-end').addEventListener('click', () => finishGame());

function gameTick() {
    if (!gameState) return;
    if (Date.now() >= gameState.endsAt) { finishGame(); return; }
    if (gameState.type === 'capture') checkCaptures();
    else coverTrailFromPlayer();
    gameHudUpdate();
}
function gameOnPlayerMove() {
    if (!gameState) return;
    if (gameState.type === 'capture') checkCaptures();
    else coverTrailFromPlayer();
    gameHudUpdate();
}

function beginPlay(session) {
    if (!tracker || !tracker.map || !syncMe()) return;
    const settings = session.settings || {};
    const minutes = Number(settings.minutes) || 2;
    const endsAt = Date.parse(settings.windowEndsAt)
        || (Date.parse(session.startedAt) || Date.now()) + minutes * 60000;
    if (endsAt <= Date.now()) {
        // window already over: show the leaderboard instead
        document.getElementById('games-panel').classList.remove('hidden');
        renderGameResults({ type: session.gameType === 'cover_area' ? 'cover' : 'capture',
            score: (myParticipant(session) || {}).score || 0,
            best: (myParticipant(session) || {}).score || 0,
            sessionId: session.id, participants: session.participants });
        document.getElementById('games-list').classList.add('hidden');
        document.getElementById('game-results').classList.remove('hidden');
        return;
    }
    const me = syncMe();
    const mine = myParticipant(session);
    const base = {
        sessionId: session.id, hostId: session.hostId,
        isHost: session.hostId === me,
        participants: session.participants || [],
        settings, startedAt: Date.parse(session.startedAt) || Date.now(),
        endsAt, score: mine ? mine.score : 0, captures: [],
        lastScorePush: 0,
    };
    if (session.gameType === 'cover_area') {
        const radiusM = Number(settings.radiusM) || 1000;
        const centre = (settings.centre && Number.isFinite(settings.centre.lat))
            ? settings.centre : tracker.map.getCenter();
        startGameCommon({ ...base, type: 'cover', radiusM,
            centre: { lat: centre.lat, lng: centre.lng },
            coveredPct: base.score, samples: coverSamples(radiusM),
            trail: [], canvasRenderer: L.canvas({ padding: 0.5 }) });
        L.circle([centre.lat, centre.lng], {
            radius: radiusM, color: '#1d6a43', weight: 2, dashArray: '7 6',
            fillColor: '#1d6a43', fillOpacity: 0.05, interactive: false,
        }).addTo(gameState.layer);
        panMapTo(tracker.map, [centre.lat, centre.lng]);
        rebuildCoverTrail(session.id);
        coverTrailFromPlayer();
    } else {
        startGameCommon({ ...base, type: 'capture', targets: [] });
        for (let i = 0; i < CAPTURE_TARGETS; i++) spawnCaptureTarget();
        const pos = gamePlayerPos();
        if (pos) panMapTo(tracker.map, [pos.lat, pos.lng]);
    }
    gameHudUpdate();
}
// Rejoining a cover game: rebuild my trail from game_captures.
async function rebuildCoverTrail(sessionId) {
    const me = syncMe();
    try {
        const rows = checkSync(await sb.from('game_captures').select('*')
            .eq('session_id', sessionId).eq('user_id', me)
            .order('captured_at', { ascending: true })) || [];
        if (!gameState || gameState.sessionId !== sessionId
                || gameState.type !== 'cover') return;
        for (const row of Array.isArray(rows) ? rows : []) {
            addCoverTrailPoint(row.lat, row.lng, false);
        }
        gameHudUpdate();
    } catch (e) { /* offline: trail restarts from here, score kept */ }
}

// Capture dots: targets spawn around each player's own location;
// capture checks run against the real GPS marker on every fix/tick.
function spawnCaptureTarget() {
    const pos = gamePlayerPos() || tracker.map.getCenter();
    for (let attempt = 0; attempt < 12; attempt++) {
        const bearing = Math.random() * Math.PI * 2;
        const dist = 140 + Math.random() * 510;
        const spot = offsetLatLng(pos.lat, pos.lng,
            Math.sin(bearing) * dist, Math.cos(bearing) * dist);
        const tooClose = gameState.targets.some(t =>
            MapTracker.distanceMeters(spot.lat, spot.lng, t.lat, t.lng) < 120);
        if (tooClose && attempt < 11) continue;
        const target = { id: localId(), lat: spot.lat, lng: spot.lng };
        target.circle = L.circle([spot.lat, spot.lng], {
            radius: CAPTURE_RADIUS_M,
            color: '#bc3229', weight: 1.5, dashArray: '5 5',
            fillColor: '#bc3229', fillOpacity: 0.08,
            interactive: false,
        }).addTo(gameState.layer);
        target.marker = L.marker([spot.lat, spot.lng], {
            icon: L.divIcon({
                className: 'game-target-icon',
                html: '<div class="game-target"></div>',
                iconSize: [34, 34],
                iconAnchor: [17, 17],
            }),
            interactive: false,
            keyboard: false,
        }).addTo(gameState.layer);
        gameState.targets.push(target);
        return;
    }
}
function checkCaptures() {
    if (!gameState || gameState.type !== 'capture') return;
    const pos = gamePlayerPos();
    if (!pos) return;
    for (const target of [...gameState.targets]) {
        if (MapTracker.distanceMeters(pos.lat, pos.lng, target.lat, target.lng) <= CAPTURE_RADIUS_M) {
            gameState.targets = gameState.targets.filter(t => t !== target);
            gameState.layer.removeLayer(target.marker);
            gameState.layer.removeLayer(target.circle);
            gameState.score += 1;
            const capture = { id: localId(), lat: target.lat, lng: target.lng,
                points: 1, ts: new Date().toISOString(),
                metadata: { kind: 'capture' } };
            gameState.captures.push(capture);
            queueGameCapture(capture);
            queueGameScore(true);
            spawnCaptureTarget();
        }
    }
}
function hostCaptureGame() {
    if (!tracker || !tracker.map || !isPerkUnlocked('game_capture_dots')) return;
    const minutes = Number(segmentedValue('capture-time', 'minutes') || 2);
    createLobby('capture_dots',
        { minutes, captureRadiusM: CAPTURE_RADIUS_M, targets: CAPTURE_TARGETS });
}
document.getElementById('capture-start').addEventListener('click', hostCaptureGame);

// Cover area
function coverSamples(radiusM) {
    const spacing = Math.max(20, radiusM / 16);
    const samples = [];
    for (let x = -radiusM; x <= radiusM; x += spacing) {
        for (let y = -radiusM; y <= radiusM; y += spacing) {
            if (x * x + y * y <= radiusM * radiusM) samples.push({ x, y });
        }
    }
    return samples;
}
// Pure % covered: share of grid samples inside the area that fall
// within coverRadiusM of any trail point (metres from the centre).
function computeCoverPercent(samples, trail, coverRadiusM) {
    if (!samples.length || !trail.length) return 0;
    const r2 = coverRadiusM * coverRadiusM;
    let covered = 0;
    for (const sample of samples) {
        for (const point of trail) {
            const dx = sample.x - point.x;
            if (dx > coverRadiusM || dx < -coverRadiusM) continue;
            const dy = sample.y - point.y;
            if (dx * dx + dy * dy <= r2) { covered++; break; }
        }
    }
    return (covered / samples.length) * 100;
}
function addCoverTrailPoint(lat, lng, record) {
    const centre = gameState.centre;
    const point = {
        x: (lng - centre.lng) * 111320 * Math.cos(centre.lat * Math.PI / 180),
        y: (lat - centre.lat) * 111320,
    };
    const last = gameState.trail[gameState.trail.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 15) return false;
    gameState.trail.push(point);
    if (gameState.trail.length <= 600) {
        L.circle([lat, lng], {
            radius: COVER_CIRCLE_M,
            stroke: false, fillColor: '#1d6a43', fillOpacity: 0.2,
            interactive: false,
            renderer: gameState.canvasRenderer,
        }).addTo(gameState.layer);
    }
    const computed = computeCoverPercent(
        gameState.samples, gameState.trail, COVER_CIRCLE_M);
    // rebuilding from server captures never lowers a synced score
    gameState.coveredPct = record ? computed
        : Math.max(gameState.coveredPct, computed);
    gameState.score = Math.round(gameState.coveredPct * 10) / 10;
    if (record) {
        const capture = { id: localId(), lat, lng, points: 0,
            ts: new Date().toISOString(), metadata: { kind: 'trail' } };
        gameState.captures.push(capture);
        queueGameCapture(capture);
        queueGameScore(false);
    }
    return true;
}
function coverTrailFromPlayer() {
    if (!gameState || gameState.type !== 'cover') return;
    const pos = gamePlayerPos();
    if (!pos) return;
    addCoverTrailPoint(pos.lat, pos.lng, true);
}
function hostCoverGame() {
    if (!tracker || !tracker.map || !isPerkUnlocked('game_cover_area')) return;
    const radiusM = Number(segmentedValue('cover-size', 'radius') || 1000);
    const minutes = Number(segmentedValue('cover-time', 'minutes') || 10);
    const centreChoice = segmentedValue('cover-centre', 'centre') || 'me';
    const pos = gamePlayerPos();
    const centreLatLng = (centreChoice === 'me' && pos) ? pos : tracker.map.getCenter();
    createLobby('cover_area', { minutes, radiusM,
        coverCircleM: COVER_CIRCLE_M, centreChoice,
        centre: { lat: centreLatLng.lat, lng: centreLatLng.lng } });
}
document.getElementById('cover-start').addEventListener('click', hostCoverGame);

// Leaderboard from game_participants (fresh fetch, cache fallback).
async function fetchLeaderboard(sessionId, fallback) {
    const me = syncMe();
    try {
        const rows = checkSync(await sb.from('game_participants').select('*')
            .eq('session_id', sessionId)) || [];
        const ids = (Array.isArray(rows) ? rows : []).map(r => r.user_id);
        const profiles = ids.length ? (checkSync(await sb.from('profiles')
            .select('id, username').in('id', ids)) || []) : [];
        const names = {};
        for (const p of Array.isArray(profiles) ? profiles : []) {
            if (p && p.id) names[p.id] = p.id === me ? 'You' : (p.username || 'Friend');
        }
        const board = (Array.isArray(rows) ? rows : []).map(r => ({
            userId: r.user_id, username: names[r.user_id] || 'Friend',
            score: Number(r.score) || 0,
        }));
        if (board.length) return board;
    } catch (e) { /* offline: cached participants below */ }
    return fallback || [];
}
async function renderGameResults(finished) {
    const suffix = finished.type === 'cover' ? '%' : '';
    document.getElementById('game-results-title').textContent =
        finished.type === 'capture' ? 'Capture dots' : 'Cover area';
    document.getElementById('game-result-value').textContent =
        `${finished.score}${suffix}`;
    document.getElementById('game-result-best').textContent =
        `${finished.best}${suffix}`;
    const me = syncMe();
    let rows = finished.sessionId
        ? await fetchLeaderboard(finished.sessionId, finished.participants)
        : (finished.participants || []);
    rows = rows.map(r => r.userId === me
        ? { ...r, username: 'You', score: Math.max(r.score, finished.score) }
        : r);
    if (!rows.some(r => r.userId === me)) {
        rows.push({ userId: me, username: 'You', score: finished.score });
    }
    rows.sort((a, b) => b.score - a.score);
    const list = document.getElementById('game-scores-list');
    list.innerHTML = '';
    for (const row of rows) {
        const el = document.createElement('div');
        el.className = 'game-score-row' + (row.userId === me ? ' me' : '');
        const name = document.createElement('span');
        name.textContent = row.username;
        const score = document.createElement('span');
        score.textContent = `${row.score}${suffix}`;
        el.append(name, score);
        list.appendChild(el);
    }
}
function finishGame() {
    if (!gameState) return;
    const finished = gameState;
    if (finished.type === 'capture') checkCaptures();
    else coverTrailFromPlayer();
    queueGameScore(true);
    // Host ending (or the window expiring on the host) finishes the
    // session for everyone; a joiner ending only locks in their score.
    if (finished.isHost && finished.sessionId) {
        enqueueSync({ type: 'game-session', session: {
            id: finished.sessionId, hostId: finished.hostId,
            gameType: finished.type === 'capture' ? 'capture_dots' : 'cover_area',
            status: 'finished', settings: finished.settings,
            startedAt: new Date(finished.startedAt).toISOString(),
            endedAt: new Date().toISOString(),
        } });
        _remoteGames = _remoteGames.filter(g => g.id !== finished.sessionId);
    }
    const games = loadGames();
    let best;
    if (finished.type === 'capture') {
        best = Math.max(games.best.capture, finished.score);
        games.best.capture = best;
    } else {
        const key = String(finished.radiusM);
        best = Math.max(games.best.cover[key] || 0, finished.score);
        games.best.cover[key] = best;
    }
    // Local cache of the finished session (best-score history and the
    // migration source if the server writes never landed).
    const record = {
        id: finished.sessionId || localId(),
        gameType: finished.type === 'capture' ? 'capture_dots' : 'cover_area',
        status: 'finished',
        settings: finished.settings,
        score: finished.score,
        startedAt: new Date(finished.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        captures: finished.captures,
    };
    games.sessions = [...games.sessions.filter(s => s.id !== record.id), record]
        .slice(-50);
    saveGames(games);
    const participants = (finished.participants || []).map(p =>
        p.userId === syncMe() ? { ...p, score: finished.score } : p);
    cleanupGame();
    document.getElementById('games-panel').classList.remove('hidden');
    document.getElementById('games-list').classList.add('hidden');
    document.getElementById('game-results').classList.remove('hidden');
    renderGamesPanel();
    renderGameResults({ type: finished.type, score: finished.score, best,
        sessionId: finished.sessionId, participants });
    ensureGamesPolling();
}
document.getElementById('game-results-close').addEventListener('click', () => {
    document.getElementById('game-results').classList.add('hidden');
    document.getElementById('games-list').classList.remove('hidden');
    renderGamesPanel();
    fetchGamesSync();
});

// Chunk 3 migration: finished local-only sessions upload once
// (session + my participant score + captures, all idempotent by id,
// so sessions that already synced live re-push harmlessly). Best
// scores stay as the local cache. Local invite-proxy unlocks cannot
// migrate — perk_unlocks is RPC-only — so they simply stop counting
// once server perks load; the selected skin migrates in
// fetchPerksSync when its perk exists server-side.
async function migrateLocalSync3() {
    const me = syncMe();
    if (!me || loadMigrated().done3) return true;
    const games = loadGames();
    let ok = true;
    let changed = false;
    for (const session of games.sessions) {
        if (!isUuid(session.id)) { session.id = localId(); changed = true; }
        if (loadMigrated().games.includes(session.id)) continue;
        try {
            const sessionOk = await pushGameSession({
                id: session.id, hostId: me,
                gameType: session.gameType === 'cover_area'
                    ? 'cover_area' : 'capture_dots',
                status: 'finished', settings: session.settings || {},
                startedAt: session.startedAt || null,
                endedAt: session.endedAt || null,
            });
            if (!sessionOk) { ok = false; continue; }
            const participantOk = await pushGameParticipant(
                { sessionId: session.id, score: session.score || 0 });
            if (!participantOk) { ok = false; continue; }
            let capturesOk = true;
            for (const capture of session.captures || []) {
                if (!isUuid(capture.id)) { capture.id = localId(); changed = true; }
                const captureOk = await pushGameCapture({
                    ...capture, sessionId: session.id,
                    metadata: capture.metadata || {},
                });
                if (!captureOk) { ok = false; capturesOk = false; break; }
            }
            if (sessionOk && participantOk && capturesOk) markMigrated('games', session.id);
        } catch (e) {
            if (isPermanentSyncError(e)) {
                console.warn('Game migration skipping session', e.message);
                markMigrated('games', session.id);
            } else ok = false;
        }
    }
    if (changed) saveGames(games);
    if (ok) { const mig = loadMigrated(); mig.done3 = true; saveMigrated(mig); }
    updateSyncStatus();
    return ok;
}
