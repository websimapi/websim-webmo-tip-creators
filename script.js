document.addEventListener('DOMContentLoaded', main);

async function main() {
    const currentUser = await window.websim.getCurrentUser();
    const loadingEl = document.getElementById('loading');
    
    if (!currentUser) {
        loadingEl.innerHTML = '<h1>Please log in to use Webmo</h1>';
        return;
    }

    try {
        const usersGrid = document.getElementById('users-grid');
        const followedUsers = await getFollowedUsers(currentUser.id);
        
        if (followedUsers.length === 0) {
            loadingEl.textContent = "You aren't following anyone yet. Find some creators to follow!";
            return;
        }

        loadingEl.style.display = 'none';

        // Render placeholder cards immediately
        followedUsers.forEach(user => {
            const userCard = renderUser(user);
            usersGrid.appendChild(userCard);
        });

        // Asynchronously fetch tips for each user and update their card
        const tipPromises = followedUsers.map(async (user) => {
            const totalTips = await getTotalTipsForUser(user);
            const card = document.getElementById(`user-card-${user.id}`);
            if (card) {
                updateCardWithTips(card, totalTips);
            }
        });

        // Wait for all calculations to finish
        await Promise.all(tipPromises);

        // Now sort the cards in the DOM based on the fetched tips
        const cards = Array.from(usersGrid.children);
        cards.sort((a, b) => {
            const tipsA = parseInt(a.dataset.totalTips, 10) || 0;
            const tipsB = parseInt(b.dataset.totalTips, 10) || 0;
            return tipsB - tipsA;
        });
        
        // Re-append cards in the new sorted order
        cards.forEach(card => usersGrid.appendChild(card));
        
        setupModal();

    } catch (error) {
        console.error("Failed to initialize Webmo:", error);
        loadingEl.textContent = "Could not load data. Please try again later.";
    }
}

async function getFollowedUsers(userId) {
    // Note: This fetches up to 100 followed users. For more, pagination would be needed.
    const response = await fetch(`/api/v1/users/${userId}/following?first=100`);
    if (!response.ok) throw new Error("Failed to fetch followed users");
    const data = await response.json();
    return data.following.data.map(f => f.follow.user);
}

async function getTotalTipsForUser(user) {
    try {
        // Fetch user's projects
        const projectsResponse = await fetch(`/api/v1/users/${user.id}/projects?first=100&posted=true`);
        if (!projectsResponse.ok) return 0;
        const projectsData = await projectsResponse.json();
        const projects = projectsData.projects.data;

        if (projects.length === 0) {
            return 0;
        }

        // Fetch stats for all projects in parallel
        const statsPromises = projects.map(p => 
            fetch(`/api/v1/projects/${p.project.id}/stats`).then(res => res.ok ? res.json() : null)
        );
        const statsResults = await Promise.all(statsPromises);

        // Sum up the total tips
        const totalTips = statsResults.reduce((sum, stats) => {
            return sum + (stats?.total_tip_amount || 0);
        }, 0);

        return totalTips;
    } catch (error) {
        console.error(`Failed to get tips for ${user.username}:`, error);
        return 0; // Return 0 if there's an error for a specific user
    }
}

function renderUser(user) {
    const card = document.createElement('div');
    card.className = 'user-card';
    card.dataset.username = user.username;
    card.id = `user-card-${user.id}`; // Unique ID for updating later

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
    card.dataset.totalTips = totalTips; // Store for sorting
    const tipsElement = card.querySelector('.total-tips');
    tipsElement.innerHTML = `
        ${totalTips.toLocaleString()}
        <span>Total Tips Received</span>
    `;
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