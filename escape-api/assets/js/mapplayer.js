//Heavily inspired by https://github.com/gojko/hexgridwidget, but altered to not require JQuery

var selectedSpace = null;

var selectedSpace2 = {
    row: -99,
    col: '!'
}

const PlayerTeams = {
    Human: 'Human',
    Alien: 'Alien',
    Spectator: 'Spectator'
}

const ClickModes = {
    Moving: 'Moving',
    Noise: 'Noise',
    Spotlight: 'Spotlight',
    CatGreen: 'CatGreen',
    CatRed: 'CatRed',
    None: 'None'
}

let gameHasEnded = false;
let roleDescription = '';
let modifierDescriptions = null;
let showYourTurnNotification = true;
let currentTurn = 0;
let autoTurnEnd = false;
let endTurnReminder = null;

const playerNameExtractor = new RegExp(/Player \'(?<PlayerName>[^\']+)\'/g);

var clickMode = ClickModes.None;

function drawMap(map) {
    if (map) {
        MAP = map;
        clearGrid();
        createGrid(MAP.rows, MAP.cols, document.getElementById("gridParent"));
        drawMapOnPage();
    } else {
        console.error("No map given")
    }
}

function hexClick(event) {
    console.log('hex click');
    if (gameHasEnded) {
        showNotification('The Game has ended', 'Error')
        return
    }

    if (thisPlayer.team == PlayerTeams.Spectator || !isThisPlayersTurn) {
        showNotification('It\'s not your turn!', 'Error')
        return
    }

    var row = parseInt(event.target.getAttribute('hex-row') ?? -99);
    var col = event.target.getAttribute('hex-column') ?? "!";

    var actionToSend = {}
    if (clickMode == ClickModes.Moving) {
        if (selectedSpace?.row == row && selectedSpace?.col == col) {
            setPlayerHasMoved(true);
            actionToSend = {
                gameId: thisGameStateId,
                action: {
                    type: 'Movement',
                    turn: {
                        toRow: row,
                        toCol: col
                    }
                }
            }
            sendWsMessage(ws, 'submitAction', actionToSend);
            selectedSpace = null;
        } else {
            selectedSpace = {
                row: row,
                col: col
            }

            document.querySelectorAll('.hexfield.selected').forEach(x => x.classList.remove('selected'))
            event.target.classList.add('selected')
        }
    } else if (clickMode == ClickModes.Noise) {
        if (selectedSpace?.row == row && selectedSpace?.col == col) {
            greenCardConfirm();
        } else {
            selectedSpace = {
                row: row,
                col: col
            }
            document.querySelectorAll('.hexfield.selected').forEach(x => x.classList.remove('selected'))
            event.target.classList.add('selected')

            document.getElementById("greenCard-confirm").style.display = ''
        }
    } else if (clickMode == ClickModes.Spotlight) {
        if (selectedSpace?.row == row && selectedSpace?.col == col) {
            spotlightConfirm();
        } else {
            selectedSpace = {
                row: row,
                col: col
            }
            document.querySelectorAll('.hexfield.selected').forEach(x => x.classList.remove('selected'))
            event.target.classList.add('selected')

            document.getElementById("spotlight-confirm").style.display = ''
        }
    } else if (clickMode == ClickModes.CatRed) {
        selectedSpace = {
            row: thisPlayer.row,
            col: thisPlayer.col
        }
        selectedSpace2 = {
            row: row,
            col: col
        }
        document.querySelectorAll('.hexfield.selected').forEach(x => x.classList.remove('selected'))
        event.target.classList.add('selected')

        document.getElementById("cat-confirm").style.display = ''
    } else if (clickMode == ClickModes.CatGreen) {
        var deselectedSpace = document.getElementById(`hex-${selectedSpace2.col}-${selectedSpace2.row}`)
        if (deselectedSpace) {
            deselectedSpace.classList.remove("selected")
        }
        if(selectedSpace){
            selectedSpace2 = {
                row: selectedSpace.row,
                col: selectedSpace.col
            }
        }
        selectedSpace = {
            row: row,
            col: col
        }
        event.target.classList.add('selected')

        if (selectedSpace2.row != -99 && selectedSpace2.col != '!') {
            document.getElementById("cat-confirm").style.display = ''
        }
    }



}

function showPlayerChoicePopup(mode) {
    console.log('showing player choice', mode)
    let popup = document.getElementById("playerChoice-popup");
    let title = document.getElementById("playerChoice-title");
    let content = document.getElementById("playerChoice-content");

    title.innerHTML = '';

    for (let child of content.children) {
        child.style.display = 'none'
    }

    if (mode == 'greenCard') {
        console.log('greencard')
        document.getElementById("greenCard-confirm").style.display = 'none'
        document.getElementById("playerChoice-greenCard").style.display = '';

        popup.style.color = 'lime'
        popup.style.border = '2px solid lime'

        let content_info = document.getElementById('playerChoice-greenCard-content')
        content_info.innerHTML = ''

        typeWord(title, 'Green Card Drawn')
        typeWord(content_info, 'Choose a space to make noise in')
    } else if (mode == 'redCard') {
        console.log('redcard')
        document.getElementById("playerChoice-redCard").style.display = '';
        typeWord(title, 'Red Card Drawn')

        popup.style.color = 'red'
        popup.style.border = '2px solid red'

        let content_info = document.getElementById("playerChoice-redCard-content")
        content_info.innerHTML = ''

        typeWord(content_info, "You're about to make noise in your space")
    } else if (mode == 'attack') {
        document.getElementById("playerChoice-attack").style.display = '';
        typeWord(title, 'Attack Space?')

        popup.style.color = 'white'
        popup.style.border = '2px solid white'

        let content_info = document.getElementById("playerChoice-attack-content")
        content_info.innerHTML = ''

        typeWord(content_info, 'Would you like to attack this space?')
    } else if (mode == 'Spotlight') {
        document.getElementById("playerChoice-spotlight").style.display = '';
        typeWord(title, 'Using Spotlight')

        popup.style.color = 'white'
        popup.style.border = '2px solid white'

        let content_info = document.getElementById("playerChoice-spotlight-content")
        content_info.innerHTML = ''

        typeWord(content_info, 'Choose a space to reveal with the Spotlight')
    } else if (mode == 'Sensor') {
        document.getElementById("playerChoice-targeted").style.display = '';
        typeWord(title, 'Using Sensor')

        popup.style.color = 'white'
        popup.style.border = '2px solid white'

        let content_info = document.getElementById("playerChoice-targeted-content")
        content_info.innerHTML = ''

        typeWord(content_info, 'Choose a player to reveal with the Sensor')
    } else if (mode == 'Scanner') {
        document.getElementById("playerChoice-targeted").style.display = '';
        typeWord(title, 'Using Scanner')

        popup.style.color = 'white'
        popup.style.border = '2px solid white'

        let content_info = document.getElementById("playerChoice-targeted-content")
        content_info.innerHTML = ''

        typeWord(content_info, 'Choose a player to reveal their Role/Team with the Scanner')
    } else if (mode === 'cat-green') {
        document.getElementById("cat-confirm").style.display = 'none'
        document.getElementById("playerChoice-cat").style.display = '';

        popup.style.color = 'lime'
        popup.style.border = '2px solid lime'

        let content_info = document.getElementById('playerChoice-cat-content')
        content_info.innerHTML = ''

        typeWord(title, 'Green Card Drawn + Cat Activated')
        typeWord(content_info, 'Choose 2 spaces to make noise in')
    } else if (mode === 'cat-red') {
        document.getElementById("cat-confirm").style.display = 'none'
        document.getElementById("playerChoice-cat").style.display = '';

        popup.style.color = 'red'
        popup.style.border = '2px solid red'

        let content_info = document.getElementById('playerChoice-cat-content')
        content_info.innerHTML = ''

        typeWord(title, 'Red Card Drawn + Cat Activated')
        typeWord(content_info, 'Choose an extra space to make noise in')
    } else if (mode == 'clearCanvas') {
        document.getElementById("playerChoice-clearCanvas").style.display = '';
        typeWord(title, 'Clear All Drawings?')

        popup.style.color = 'white'
        popup.style.border = '2px solid white'

        let content_info = document.getElementById("playerChoice-clearCanvas-content")
        content_info.innerHTML = ''

        typeWord(content_info, 'Clear All Drawings?')
    }
    popup.classList.add('notification-displayed')
}

function hidePlayerChoicePopup() {
    var popup = document.getElementById("playerChoice-popup");
    popup.classList.remove('notification-displayed')
}

function redCardConfirm() {
    const actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'Noise',
            turn: {
                row: thisPlayer.row,
                col: thisPlayer.col,
                row2: -99,
                col2: "!",
            }
        }
    }
    sendWsMessage(ws, 'submitAction', actionToSend)
    hidePlayerChoicePopup();
}

function greenCardConfirm() {
    document.querySelectorAll('.hexfield.selected').forEach(x => x.classList.remove('selected'))
    clickMode = ClickModes.Moving
    const actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'Noise',
            turn: {
                row: selectedSpace.row,
                col: selectedSpace.col,
                row2: -99,
                col2: "!"
            }
        }
    }
    sendWsMessage(ws, 'submitAction', actionToSend)
    hidePlayerChoicePopup();
    selectedSpace = null;
}

function catConfirm() {
    document.querySelectorAll('.hexfield.selected').forEach(x => x.classList.remove('selected'))
    clickMode = ClickModes.Moving
    const actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'Noise',
            turn: {
                row: selectedSpace.row,
                col: selectedSpace.col,
                row2: selectedSpace2.row,
                col2: selectedSpace2.col
            }
        }
    }
    sendWsMessage(ws, 'submitAction', actionToSend)
    hidePlayerChoicePopup();
    selectedSpace = null;
}

function spotlightConfirm() {
    document.querySelectorAll('.hexfield.selected').forEach(x => x.classList.remove('selected'))
    clickMode = ClickModes.Moving
    const actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'PlayCard',
            turn: {
                name: 'Spotlight',
                row: selectedSpace.row,
                col: selectedSpace.col
            }
        }
    }
    sendWsMessage(ws, 'submitAction', actionToSend)
    hidePlayerChoicePopup();
    selectedSpace = null
}

function sensorConfirm(playerId) {
    hidePlayerChoicePopup();
    clickMode = ClickModes.Moving;

    const actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'PlayCard',
            turn: {
                name: 'Sensor',
                targetPlayer: playerId
            }
        }
    }

    sendWsMessage(ws, 'submitAction', actionToSend)
}

function scannerConfirm(playerId) {
    hidePlayerChoicePopup();
    clickMode = ClickModes.Moving;

    const actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'PlayCard',
            turn: {
                name: 'Scanner',
                targetPlayer: playerId
            }
        }
    }

    sendWsMessage(ws, 'submitAction', actionToSend)
}

function attack(isAttacking) {
    var actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'Attack',
            turn: {
                row: isAttacking ? thisPlayer.row : -99,
                col: isAttacking ? thisPlayer.col : "!"
            }
        }
    }

    sendWsMessage(ws, 'submitAction', actionToSend);
    hidePlayerChoicePopup();
}

function confirmClear(isClearing) {
    if (isClearing) {
        eraseCanvas();
    }
    hidePlayerChoicePopup();
}

function renderPlayerHand() {
    let hand = document.getElementById("cards")
    hand.replaceChildren()

    if (thisPlayer?.hand?.length > 0) {
        for (let card of thisPlayer?.hand) {
            let node = document.createElement("div")
            node.classList = 'card'
            node.innerHTML = `${card.name}`
            node.onclick = () => cardClick(card)

            let tooltip = document.createElement("div")
            tooltip.classList.add("tooltip")
            tooltip.innerText = card.description;
            node.appendChild(tooltip)

            hand.appendChild(node)
        }
    }
}

function cardClick(card) {
    if (thisPlayer.team == PlayerTeams.Spectator || !isThisPlayersTurn) {
        showNotification('It\'s not your turn!', 'Error')
        return
    }
    if ([ClickModes.CatGreen, ClickModes.CatRed, ClickModes.Noise, ClickModes.Spotlight].includes(clickMode)) {
        showNotification("Finish what you're doing first!", "Error")
        return;
    }

    showYourTurnNotification = false;

    if (card.name === "Spotlight") {
        clickMode = ClickModes.Spotlight;
        showPlayerChoicePopup(card.name)
        return;
    }
    else if (card.name === 'Sensor') {
        var playerList = document.getElementById("playerChoice-targeted-playerList")
        playerList.replaceChildren() //Important: Clear the player list so new players joining don't cause duplicate rendering

        for (let player of gamePlayerList) {
            playerEntry = document.createElement("button")
            playerEntry.innerText = player.name
            playerEntry.style.setProperty('--button-color', 'red')
            playerEntry.onclick = () => {
                sensorConfirm(player.id)
            }

            playerList.appendChild(playerEntry)
        }

        showPlayerChoicePopup(card.name)

        return;
    }
    else if (card.name === 'Scanner') {
        var playerList = document.getElementById("playerChoice-targeted-playerList")
        playerList.replaceChildren() //Important: Clear the player list so new players joining don't cause duplicate rendering

        for (let player of gamePlayerList) {
            playerEntry = document.createElement("button")
            playerEntry.innerText = player.name
            playerEntry.style.setProperty('--button-color', 'red')
            playerEntry.onclick = () => {
                scannerConfirm(player.id)
            }

            playerList.appendChild(playerEntry)
        }

        showPlayerChoicePopup(card.name)

        return;
    }
    let toSend = {
        gameId: thisGameStateId,
        action: {
            type: 'PlayCard',
            turn: {
                name: card.name
            }
        }
    }
    sendWsMessage(ws, 'submitAction', toSend)
}

async function renderTeamCard() {
    var teamCard = document.getElementById("team")
    teamCard.innerHTML = `<span>${thisPlayer.team}</span>`;
    teamCard.style.setProperty('--team-color', getTeamColor())
}

async function renderRoleCard() {
    var roleCard = document.getElementById("role")
    roleCard.innerHTML = `<span>${thisPlayer.role}</span>`;
    roleCard.style.setProperty('--team-color', getTeamColor())

    if(thisPlayer.role?.length > 0 && thisPlayer.role !== 'No Role'){
        let tooltip = document.createElement("div")
        tooltip.classList.add("tooltip")
        tooltip.innerText = roleDescription;
        roleCard.appendChild(tooltip);
    }
}

async function renderStatusEffects() {
    var statusEffectList = document.getElementById("status-effects")
    statusEffectList.replaceChildren()
    statusEffectList.style.setProperty('--team-color', "white")

    let title = document.createElement("h5")
    title.innerText = thisPlayer?.statusEffects?.length > 0 ? "Current Status Effects" : "No Status Effects"
    title.style.marginTop = '5px'
    statusEffectList.appendChild(title)

    for (let statusEffect of thisPlayer.statusEffects) {
        let entry = document.createElement("span")
        entry.innerText = `${statusEffect.name} (${statusEffect.usesLeft})`
        entry.classList.add('status-effect-entry')

        let tooltip = document.createElement("div")
        tooltip.classList.add("tooltip")
        tooltip.innerText = statusEffect.description;
        entry.appendChild(tooltip);

        statusEffectList.appendChild(entry)
    }
}

async function renderTurnOrder() {
    var turnOrderList = document.getElementById('turn-order')
    turnOrderList.replaceChildren();
    turnOrderList.style.setProperty('--team-color', "white")

    let title = document.createElement("h5")
    title.innerText = "Turn Order"
    turnOrderList.appendChild(title)

    for (let player of gamePlayerList) {
        let entry = document.createElement("span")
        entry.innerText = `${player.name}`
        if (player.name === thisPlayer.name) {
            entry.innerText += ' (You)'
        }
        if (player.isThisPlayersTurn) {
            entry.classList.add("current-player-turn")
        }

        turnOrderList.appendChild(entry);
    }
}

async function renderModifierList(gameModifiers){
    if(modifierDescriptions === null){
        await fetch('/api/modifierDescriptions')
            .then(resp => resp.json())
            .then(apiObj => {
                modifierDescriptions = apiObj
            })
    }

    let modifierListControls = document.getElementById("modifier-list-controls");
    let modifiersCard = document.getElementById("modifier-list");
    let list = modifiersCard.querySelector("#modifier-descriptions");
    list.replaceChildren();

    let activeGameModes = Object.keys(gameModifiers).filter(val => val !== 'autoTurnEnd' && gameModifiers[val] === true);
    if(activeGameModes?.length > 0){
        modifierListControls.style.display = '';
    }else{
        modifierListControls.style.display = 'none';
    }

    for(let mode of activeGameModes){
        if(modifierDescriptions[mode]?.length > 0){
            let li = document.createElement("li");
            let descriptionHTML = '';

            if(mode === 'evacuationMode'){
                descriptionHTML = modifierDescriptions[mode].replace('[%VAR]', gameModifiers.evacuationTiming);
            }else if(mode === 'survivalMode'){
                descriptionHTML = modifierDescriptions[mode].replace('[%VAR]', gameModifiers.numTurns);
            }else if(mode === 'unstablePodsMode'){
                let condition = '';
                switch (gameModifiers.podUnblockTiming){
                    case -2:
                        condition = 'on even-numbered turns';
                        break;
                    case -1:
                        condition = 'on odd-numbered turns';
                        break;
                    default:
                        condition = `starting on Turn ${gameModifiers.podUnblockTiming}`;
                        break;
                }
                descriptionHTML = modifierDescriptions[mode].replace('[%VAR]', condition);
            }else{
                descriptionHTML = modifierDescriptions[mode];
            }

            li.innerHTML = descriptionHTML;
            list.appendChild(li);
        }
    }
}

function switchPlayerSpectating(){
    let wantToSpectate = thisPlayer.team != PlayerTeams.Spectator;
    showNotification('Be aware, the host can override this!', 'Heads up')

    sendWsMessage(ws, 'spectate', { spectating: wantToSpectate})
}

function renderSpectatorView(gameState) {
    //Render the locations of every player still in the game and style their spaces accordingly
    for (let player of gameState.players.filter(p => p.team != PlayerTeams.Spectator)) {
        let playerSpace = document.getElementById(`hex-${player.col}-${player.row}`)
        let playersHere = gameState.players.filter(p => p.row == player.row && p.col == player.col)
        let teamsHere = ''
        if (playersHere.some(p => p.team == PlayerTeams.Human)) {
            teamsHere += PlayerTeams.Human
        }
        if (playersHere.some(p => p.team == PlayerTeams.Alien)) {
            teamsHere += PlayerTeams.Alien
        }

        switch (teamsHere) {
            case PlayerTeams.Human:
                playerSpace.classList.add('player-human')
                playerSpace.setAttribute('tooltip-color', 'deepskyblue')
                break;
            case PlayerTeams.Alien:
                playerSpace.classList.add('player-alien')
                playerSpace.setAttribute('tooltip-color', 'red')
                break;
            case PlayerTeams.Human + PlayerTeams.Alien:
                playerSpace.classList.add('player-both')
                playerSpace.setAttribute('tooltip-color', 'mediumpurple')
                break;
        }

        playerSpace.setAttribute('tooltip-text', playersHere.map(p => p.name).join(', '))
        playerSpace.onmousemove = (event) => showSpaceTooltip(event)
        playerSpace.onmouseleave = (event) => hideSpaceTooltip(event)
    }
}

function renderTurnNumber(turnNum, maxTurns, mapName) {
    currentTurn = turnNum;
    var turnNumContainer = document.getElementById("turn-number")
    turnNumContainer.innerHTML = `<h4 style="margin-top: 5px">${mapName}</h4><div>Turn ${turnNum} / ${maxTurns}<div>`
}

function getTeamColor() {
    switch (thisPlayer.team) {
        case PlayerTeams.Human:
            return "deepskyblue"
        case PlayerTeams.Alien:
            return "red"
        case PlayerTeams.Spectator:
            return "white"
        default:
            return "white"
    }
}

function initializeEventLog(players) {
    const tablist = document.getElementById('tab-selector')
    const eventLog = document.getElementById("event-log")

    eventLog.onmouseleave = () => {
        document.querySelectorAll(".noiseevent").forEach(el => el.classList.remove("noiseevent"))
        document.querySelectorAll(".cardevent").forEach(el => el.classList.remove("cardevent"))
        document.querySelectorAll(".attackevent").forEach(el => el.classList.remove("attackevent"))
    }

    tablist.onchange = (event) => viewPlayerEvents(event.target.value);

    let option = document.createElement("option")
    option.value = 'all';
    option.innerText = `All Players`
    tablist.appendChild(option)

    let log = document.createElement("div")
    log.id = `event-log-all`
    log.classList.add("tabcontent")
    eventLog.appendChild(log) 

    for (let player of players) {
        let option = document.createElement("option")
        option.value = player.name;
        option.innerText = `${player.name}`
        tablist.appendChild(option)

        let log = document.createElement("div")
        log.id = `event-log-${player.name}`
        log.classList.add("tabcontent")
        eventLog.appendChild(log)
    }  

    let previousEventLog = window.localStorage.getItem('efaios-eventlog')
    if (previousEventLog) {
        let eventLog = JSON.parse(previousEventLog);
        for (let e of eventLog) {
            addEvent(e.turn, e.playerName, e.description)
        }
    }
    viewPlayerEvents(players[0].name)
}

function toggleEventLog(open) {
    let eventLog = document.getElementById('event-log');
    let openIcon = document.getElementById('event-toggle-open');
    let closeIcon = document.getElementById('event-toggle-close');
    let eventToggle = document.getElementById('event-log-controls');
    let tabselector = document.getElementById('tab-selector')

    if (open) {
        eventToggle.title = 'Close Event Log';
        eventToggle.classList.add('show');
        openIcon.style.display = 'none';
        closeIcon.style.display = '';
        eventLog.classList.add('show');
        viewPlayerEvents(tabselector.value)
    } else {
        eventToggle.title = 'Open Event Log';
        eventToggle.classList.remove('show')
        openIcon.style.display = '';
        closeIcon.style.display = 'none';
        eventLog.classList.remove('show');      
    }
}

function toggleModifierList(open) {
    let modifierList = document.getElementById('modifier-list');
    let openIcon = document.getElementById('modifier-toggle-open');
    let closeIcon = document.getElementById('modifier-toggle-close');
    let modifierToggle = document.getElementById('modifier-list-controls');
    let tabselector = document.getElementById('tab-selector')

    if (open) {
        modifierToggle.title = 'Close Modifier List';
        modifierToggle.classList.add('show');
        openIcon.style.display = 'none';
        closeIcon.style.display = '';
        modifierList.classList.add('show');
        viewPlayerEvents(tabselector.value)
    } else {
        modifierToggle.title = 'Open Modifier List';
        modifierToggle.classList.remove('show')
        openIcon.style.display = '';
        closeIcon.style.display = 'none';
        modifierList.classList.remove('show');      
    }
}

function viewPlayerEvents(playerName) {
    // Declare all variables
    var i, tabcontent, tablinks;

    // Get all elements with class="tabcontent" and hide them
    tabcontent = document.getElementsByClassName("tabcontent");
    for (i = 0; i < tabcontent.length; i++) {
        tabcontent[i].classList.remove('show')
    }

    // Get all elements with class="tablinks" and remove the class "active"
    tablinks = document.getElementsByClassName("tablinks");
    for (i = 0; i < tablinks.length; i++) {
        tablinks[i].className = tablinks[i].className.replace(" active", "");
    }

    // Show the current tab, and add an "active" class to the button that opened the tab
    document.getElementById(`event-log-${playerName}`).classList.add('show')
}

function addEvent(turn, playerName, event) {
    const eventLogContainer = document.getElementById(`event-log-${playerName}`)
    let thisTurnEvents = eventLogContainer.children.namedItem(`${playerName}-turn-${turn}`)

    if (!thisTurnEvents) {
        thisTurnEvents = document.createElement('div');
        thisTurnEvents.classList = ['event-log-turn']
        thisTurnEvents.id = `${playerName}-turn-${turn}`
        thisTurnEvents.innerText = `Turn ${turn}`
        eventLogContainer.appendChild(thisTurnEvents)
    }

    let eventDesc = document.createElement("p");
    eventDesc.classList = ['event-log-turn-entry'];
    eventDesc.innerHTML = event;
    eventDesc.onmouseover = _ => highlightEventLogSpace(eventDesc.innerText)
    thisTurnEvents.appendChild(eventDesc);
    eventDesc.scrollIntoView();
}

function highlightEventLogSpace(eventText) {
    const noiseSpaceExtractor = new RegExp(/made noise at \[(?<Column>[A-Z]+)-(?<Row>\d+)\]/g)
    const attackSpaceExtractor = new RegExp(/attacked \[(?<Column>[A-Z]+)-(?<Row>\d+)\]/g)
    const regularSpaceExtractor = new RegExp(/\[(?<Column>[A-Z]+)-(?<Row>\d)\]/g)

    document.querySelectorAll(".noiseevent").forEach(el => { el.classList.remove("noiseevent"); })
    document.querySelectorAll(".cardevent").forEach(el => { el.classList.remove("cardevent"); })
    document.querySelectorAll(".attackevent").forEach(el => { el.classList.remove("attackevent"); })
    let match = noiseSpaceExtractor.exec(eventText);
    if (match) {
        let col = match.groups.Column;
        let row = match.groups.Row;
        if (col && row) {
            document.getElementById(`hex-${col}-${row}`).classList.add("noiseevent")
            return;
        }
    }
    match = attackSpaceExtractor.exec(eventText);
    if (match) {
        let col = match.groups.Column;
        let row = match.groups.Row;
        if (col && row) {
            document.getElementById(`hex-${col}-${row}`).classList.add("attackevent")
            return;
        }
    }
    match = regularSpaceExtractor.exec(eventText);
    if (match) {
        let col = match.groups.Column;
        let row = match.groups.Row;
        if (col && row) {
            document.getElementById(`hex-${col}-${row}`).classList.add("cardevent")
            return;
        }
    }
}

async function saveEventToLocalStorage(playerName, eventDescription) {
    let localStorageLog = window.localStorage.getItem("efaios-eventlog")
    let eventLog = []
    if (localStorageLog) {
        eventLog = JSON.parse(localStorageLog)
    }
    eventLog.push({ turn: currentTurn, playerName: playerName, description: eventDescription })
    window.localStorage.setItem('efaios-eventlog', JSON.stringify(eventLog))
}

function endTurn() {
    const actionToSend = {
        gameId: thisGameStateId,
        action: {
            type: 'EndTurn',
            turn: {}
        }
    }
    sendWsMessage(ws, 'submitAction', actionToSend)
    document.getElementById("endTurn-button").style.display = 'none'
    setPlayerHasMoved(false);
    clearInterval(endTurnReminder);
}

async function setPlayerHasMoved(val) {
    window.localStorage.setItem('efaios-playermoved', val)
}

function getPlayerHasMoved() {
    return window.localStorage.getItem('efaios-playermoved') === 'true'
}

function playRandomSound(soundNames){
    const soundToPlay = soundNames[Math.floor(Math.random() * soundNames.length)];

    audioManager.play(soundToPlay)
}

function initializeAudioManager(){
    audioManager.load('ambient-1', '/assets/sound/ambient-1.mp3', volume = 0.6)    
    audioManager.load('ambient-2', '/assets/sound/ambient-2.wav', volume = 0.05)    

    audioManager.load('yourturn', '/assets/sound/yourturn.mp3', volume = 0.4)

    audioManager.load('death-1', '/assets/sound/death-1.mp3', volume = 0.3)
    audioManager.load('death-2', '/assets/sound/death-2.mp3', volume = 0.3)
    audioManager.load('death-3', '/assets/sound/death-3.mp3', volume = 0.05)
    audioManager.load('death-4', '/assets/sound/death-4.mp3', volume = 0.1)

    function playAmbientSound(){
        playRandomSound(['ambient-1', 'ambient-2'])
    
        audioManager.ambientTimer = setTimeout(playAmbientSound, Math.random() * 6000000 + 120000);
    }

    setTimeout(playAmbientSound, Math.random() * 120000 + 60000)
}

function playRandomDeathSound(){
    playRandomSound(['death-1', 'death-2', 'death-3', 'death-4'])
}