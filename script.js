document.addEventListener('DOMContentLoaded', main);

// --- State Management ---
const state = {
    currentUser: null,
    allFollowedUsers: [],
    filteredUsers: [],
    currentPage: 1,
    usersPerPage: 12,
    tipCache: new Map(),
};

async function main() {
    const loadingEl = document.getElementById('loading');
    
    state.currentUser = await window.websim.getCurrentUser();
    if (!state.currentUser) {
        loadingEl.innerHTML = '<h1>Please log in to use Webmo</h1>';
        return;
    }

    setupEventListeners();

    try {
        loadingEl.textContent = 'Loading followed users...';
        state.allFollowedUsers = await getAllFollowedUsers(state.currentUser.id);
        
        if (state.allFollowedUsers.length === 0) {
            loadingEl.textContent = "You aren't following anyone yet. Find some creators to follow!";
            return;
        }

        // Initially, all users are shown
        state.filteredUsers = state.allFollowedUsers;

        // Fetch all tips in the background
        fetchAllTips(state.allFollowedUsers);

        // Render the first page
        displayPage(1);
        setupModal();

    } catch (error) {
        console.error("Failed to initialize Webmo:", error);
        loadingEl.textContent = "Could not load data. Please try again later.";
    }
}

function setupEventListeners() {
    const searchButton = document.getElementById('search-button');
    const searchInput = document.getElementById('search-input');

    searchButton.addEventListener('click', handleSearch);
    searchInput.addEventListener('keyup', (event) => {
        if (event.key === 'Enter') {
            handleSearch();
        }
    });
}

function handleSearch() {
    const searchInput = document.getElementById('search-input');
    const query = searchInput.value.toLowerCase().trim();

    if (query) {
        state.filteredUsers = state.allFollowedUsers.filter(user => 
            user.username.toLowerCase().includes(query)
        );
    } else {
        // If search is cleared, show all followed users again
        state.filteredUsers = state.allFollowedUsers;
    }
    
    displayPage(1); // Reset to the first page of results
}

function displayPage(page) {
    state.currentPage = page;
    const usersGrid = document.getElementById('users-grid');
    const loadingEl = document.getElementById('loading');
    
    usersGrid.innerHTML = ''; // Clear previous users
    loadingEl.style.display = 'none';

    if (state.filteredUsers.length === 0) {
        usersGrid.innerHTML = '<p>No users found matching your criteria.</p>';
        updatePagination(0);
        return;
    }

    const startIndex = (page - 1) * state.usersPerPage;
    const endIndex = startIndex + state.usersPerPage;
    const usersToShow = state.filteredUsers.slice(startIndex, endIndex);

    usersToShow.forEach(user => {
        const userCard = renderUser(user);
        usersGrid.appendChild(userCard);
        
        // Update with cached tips if available
        if (state.tipCache.has(user.id)) {
            const totalTips = state.tipCache.get(user.id);
            updateCardWithTips(userCard, totalTips);
        }
    });

    updatePagination(state.filteredUsers.length);
}

function updatePagination(totalUsers) {
    const paginationEl = document.getElementById('pagination');
    if (totalUsers <= state.usersPerPage) {
        paginationEl.classList.add('hidden');
        return;
    }
    
    paginationEl.classList.remove('hidden');
    paginationEl.innerHTML = '';

    const totalPages = Math.ceil(totalUsers / state.usersPerPage);

    const prevButton = document.createElement('button');
    prevButton.textContent = 'Previous';
    prevButton.className = 'page-btn';
    prevButton.disabled = state.currentPage === 1;
    prevButton.addEventListener('click', () => displayPage(state.currentPage - 1));
    paginationEl.appendChild(prevButton);

    const pageInfo = document.createElement('span');
    pageInfo.id = 'page-info';
    pageInfo.textContent = `Page ${state.currentPage} of ${totalPages}`;
    paginationEl.appendChild(pageInfo);

    const nextButton = document.createElement('button');
    nextButton.textContent = 'Next';
    nextButton.className = 'page-btn';
    nextButton.disabled = state.currentPage === totalPages;
    nextButton.addEventListener('click', () => displayPage(state.currentPage + 1));
    paginationEl.appendChild(nextButton);
}

async function getAllFollowedUsers(userId) {
    let allUsers = [];
    let hasNextPage = true;
    let cursor = null;

    while (hasNextPage) {
        const afterQuery = cursor ? `&after=${cursor}` : '';
        const response = await fetch(`/api/v1/users/${userId}/following?first=100${afterQuery}`);
        if (!response.ok) throw new Error("Failed to fetch followed users");
        
        const data = await response.json();
        const users = data.following.data.map(f => f.follow.user);
        allUsers.push(...users);

        hasNextPage = data.following.meta.has_next_page;
        cursor = data.following.meta.end_cursor;
    }
    return allUsers;
}

async function fetchAllTips(users) {
    const tipPromises = users.map(async (user) => {
        if (!state.tipCache.has(user.id)) {
            const totalTips = await getTotalTipsForUser(user);
            state.tipCache.set(user.id, totalTips);
            
            // If the card is currently on the screen, update it
            const card = document.getElementById(`user-card-${user.id}`);
            if (card) {
                updateCardWithTips(card, totalTips);
            }
        }
    });

    await Promise.allSettled(tipPromises);
    
    // Sort all users by tips once fetched
    state.allFollowedUsers.sort((a, b) => {
        const tipsA = state.tipCache.get(a.id) || 0;
        const tipsB = state.tipCache.get(b.id) || 0;
        return tipsB - tipsA;
    });

    // Re-apply filter and re-render current page to reflect sorting
    handleSearch();
    displayPage(state.currentPage);
}

async function getTotalTipsForUser(user) {
    try {
        const projectsResponse = await fetch(`/api/v1/users/${user.id}/projects?first=100&posted=true`);
        if (!projectsResponse.ok) return 0;
        const projectsData = await projectsResponse.json();
        const projects = projectsData.projects.data;

        if (projects.length === 0) return 0;

        const statsPromises = projects.map(p => 
            fetch(`/api/v1/projects/${p.project.id}/stats`).then(res => res.ok ? res.json() : null)
        );
        const statsResults = await Promise.all(statsPromises);

        const totalTips = statsResults.reduce((sum, stats) => {
            return sum + (stats?.total_tip_amount || 0);
        }, 0);

        return totalTips;
    } catch (error) {
        console.error(`Failed to get tips for ${user.username}:`, error);
        return 0;
    }
}

function renderUser(user) {
    const card = document.createElement('div');
    card.className = 'user-card';
    card.dataset.username = user.username;
    card.id = `user-card-${user.id}`;

    const avatarUrl = user.avatar_url || `https://images.websim.com/avatar/${user.username}`;
    
    card.innerHTML = `
        <img src="${avatarUrl}" alt="${user.username}'s avatar">
        <div class="username">@${user.username}</div>
        <div class="total-tips">
            <div class="spinner"></div>
            <span>Calculating...</span>
        </div>
    `;
    return card;
}

function updateCardWithTips(card, totalTips) {
    const tipsElement = card.querySelector('.total-tips');
    if (tipsElement) {
        tipsElement.innerHTML = `
            ${totalTips.toLocaleString()}
            <span>Total Tips Received</span>
        `;
    }
}

function setupModal() {
    const modal = document.getElementById('iframe-modal');
    const iframe = document.getElementById('user-profile-iframe');
    const closeModalBtn = document.getElementById('close-modal');
    const usersGrid = document.getElementById('users-grid');

    usersGrid.addEventListener('click', (event) => {
        const card = event.target.closest('.user-card');
        if (card) {
            const username = card.dataset.username;
            iframe.src = `https://websim.com/@${username}`;
            modal.classList.remove('hidden');
        }
    });

    closeModalBtn.addEventListener('click', () => {
        modal.classList.add('hidden');
        iframe.src = 'about:blank'; // Stop video/audio from playing in the background
    });

    modal.addEventListener('click', (event) => {
        if (event.target === modal) {
            modal.classList.add('hidden');
            iframe.src = 'about:blank';
        }
    });
}