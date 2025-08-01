document.addEventListener('DOMContentLoaded', main);

// --- State Management ---
const state = {
    currentUser: null,
    allFollowedUsers: [],
    filteredUsers: [],
    currentPage: 1,
    usersPerPage: 12,
    cache: { users: {} }, // Cache for tip data, loaded from localStorage
};

// --- Cache Functions ---
function loadCache() {
    try {
        const cachedData = localStorage.getItem('webmo_tip_cache');
        if (cachedData) {
            state.cache = JSON.parse(cachedData);
            if (!state.cache.users) { // Basic validation
                state.cache.users = {};
            }
        }
    } catch (error) {
        console.error("Could not load cache:", error);
        state.cache = { users: {} };
    }
}

function saveCache() {
    try {
        localStorage.setItem('webmo_tip_cache', JSON.stringify(state.cache));
    } catch (error) {
        console.error("Could not save cache:", error);
    }
}

// --- Main Application Flow ---
async function main() {
    const loadingEl = document.getElementById('loading');
    
    loadCache();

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
        
        sortUsersByCachedTips();
        state.filteredUsers = state.allFollowedUsers;

        displayPage(1);
        setupModal();

        // Start background sync to get fresh data
        syncAllUserTips(state.allFollowedUsers);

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

function sortUsersByCachedTips() {
    state.allFollowedUsers.sort((a, b) => {
        const tipsA = state.cache.users[a.id]?.totalTips || 0;
        const tipsB = state.cache.users[b.id]?.totalTips || 0;
        return tipsB - tipsA;
    });
}

// --- UI Rendering ---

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
    });

    updatePagination(state.filteredUsers.length);
}

function renderUser(user) {
    const card = document.createElement('div');
    card.className = 'user-card';
    card.dataset.username = user.username;
    card.id = `user-card-${user.id}`;

    const avatarUrl = user.avatar_url || `https://images.websim.com/avatar/${user.username}`;
    const cachedUser = state.cache.users[user.id];

    let tipsHTML;
    if (cachedUser && typeof cachedUser.totalTips === 'number') {
        tipsHTML = `
            ${cachedUser.totalTips.toLocaleString()}
            <span>Total Tips Received</span>
        `;
    } else {
        tipsHTML = `
            <div class="spinner"></div>
            <span>Calculating...</span>
        `;
    }
    
    card.innerHTML = `
        <img src="${avatarUrl}" alt="${user.username}'s avatar">
        <div class="username">@${user.username}</div>
        <div class="total-tips">
            ${tipsHTML}
        </div>
    `;
    return card;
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

function updateCardWithTips(card, totalTips) {
    const tipsElement = card.querySelector('.total-tips');
    if (tipsElement) {
        tipsElement.innerHTML = `
            ${totalTips.toLocaleString()}
            <span>Total Tips Received</span>
        `;
    }
}

// --- Data Fetching and Syncing ---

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

async function syncAllUserTips(users) {
    console.log(`Starting background sync for ${users.length} users.`);
    for (const user of users) {
        // Awaiting each one ensures they run sequentially
        await updateTipsForUser(user);
    }

    console.log("Background tip sync complete. Refreshing view with sorted data.");
    sortUsersByCachedTips();
    
    // Re-apply search filter and re-render the page to reflect final sorted order
    handleSearch();
}

async function updateTipsForUser(user) {
    try {
        // Ensure user entry exists in cache, or initialize it
        const userCache = state.cache.users[user.id] || { totalTips: 0, projects: {} };
        state.cache.users[user.id] = userCache;

        const projectsResponse = await fetch(`/api/v1/users/${user.id}/projects?first=100&posted=true`);
        if (!projectsResponse.ok) {
            console.error(`Failed to fetch projects for ${user.username}`);
            return;
        }
        
        const projectsData = await projectsResponse.json();
        // Note: This doesn't handle users with > 100 projects for simplicity.
        const liveProjects = projectsData.projects.data;
        let wasUpdated = false;

        const statsPromises = liveProjects.map(async (p) => {
            const liveProject = p.project;
            const cachedProject = userCache.projects[liveProject.id];

            // Fetch stats only if project is new or has been updated since last cache
            if (!cachedProject || new Date(cachedProject.updated_at) < new Date(liveProject.updated_at)) {
                wasUpdated = true;
                const statsRes = await fetch(`/api/v1/projects/${liveProject.id}/stats`);
                if (statsRes.ok) {
                    const stats = await statsRes.json();
                    userCache.projects[liveProject.id] = {
                        tips: stats.total_tip_amount || 0,
                        updated_at: liveProject.updated_at,
                    };
                } else {
                    console.error(`Failed to fetch stats for project ${liveProject.id}`);
                }
            }
        });
        
        await Promise.allSettled(statsPromises);

        if (wasUpdated) {
            // Recalculate total tips for the user from our (now updated) cached project data
            const newTotalTips = Object.values(userCache.projects).reduce((sum, project) => {
                return sum + (project.tips || 0);
            }, 0);

            if (userCache.totalTips !== newTotalTips) {
                 userCache.totalTips = newTotalTips;

                // Update the UI card if it is currently rendered on the page
                const card = document.getElementById(`user-card-${user.id}`);
                if (card) {
                    updateCardWithTips(card, newTotalTips);
                }
            }
            saveCache(); // Save cache if any project was updated
        }
    } catch (error) {
        console.error(`Failed to update tips for ${user.username}:`, error);
    }
}

// --- Modal ---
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