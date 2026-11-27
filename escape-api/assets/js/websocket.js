function sendWsMessage(ws, msgType, data) {
    console.info("sending message", { jsonType: msgType, data: data })
    if (!ws || !ws?.OPEN) {
        console.assert(ws, 'WebSocket has not been initialized')
        console.assert(ws?.OPEN, 'WebSocket connection is not open')
        return;
    }
    ws.send(JSON.stringify({
        jsonType: msgType,
        data: data
    }))
}

const WS_CARD = "Card"
const WS_CLOSE = "Close"
const WS_ERROR = "Error"
const WS_GAMEEVENT = "GameEvent"
const WS_GAMEOVER = "GameOver"
const WS_GAMESTATE = "GameState"
const WS_LOBBYINFO = "LobbyInfo"
const WS_MOVEMENTRESPONSE = "MovementResponse"
const WS_TURNEND = "TurnEnd"
const WS_AVAILABLEMOVEMENT = "AvailableMovement"

function handleWsMessage(message) {
    //console.info("Message inbound", message)
    let handler = null;
    switch (message.type) {
        case WS_CARD:
            handler = handleCardMessage;
            break;
        case WS_CLOSE:
            handler = handleCloseMessage;
            break;
        case WS_ERROR:
            handler = handleErrorMessage;
            break;
        case WS_GAMEEVENT:
            handler = handleGameEventMessage;
            break;
        case WS_GAMESTATE:
            handler = handleGameStateMessage;
            break;
        case WS_GAMEOVER:
            handler = handleGameOverMessage;
            break;
        case WS_LOBBYINFO:
            handler = handleLobbyInfoMessage;
            break;
        case WS_MOVEMENTRESPONSE:
            handler = handleMovementResponse;
            break;
        case WS_TURNEND:
            handler = handleTurnEnd;
            break;
        case WS_AVAILABLEMOVEMENT:
            handler = handleAvailableMovementMessage;
            break;
    }

    if (handler) {
        handler(message.data)
    }else{
        showNotification('Server sent an unknown message, message will not be processed', 'Error')
    }
}

async function handleCardMessage(cardEvent) {
    if (cardEvent.type == "White") {
        const actionToSend = {
            gameId: thisGameStateId,
            action: {
                type: 'Noise',
                turn: {
                    row: -99,
                    col: "!"
                }
            }
        }
        sendWsMessage(ws, 'submitAction', actionToSend)
    } else if (cardEvent.type == "Green") {
        if (thisPlayer.statusEffects?.some(se => se.name === "Feline")) {
            clickMode = ClickModes.CatGreen
            showPlayerChoicePopup('cat-green')
        } else {
            clickMode = ClickModes.Noise
            showPlayerChoicePopup('greenCard')
        }
    } else if (cardEvent.type == "Red") {
        if (thisPlayer.statusEffects?.some(se => se.name === "Feline")) {
            clickMode = ClickModes.CatRed
            showPlayerChoicePopup('cat-red')
        } else {
            showPlayerChoicePopup('redCard')
        }
    }

}

async function handleCloseMessage(messageData) {
    if (!gameHasEnded) {
        showNotification(messageData.message, 'Connection Lost')
    }
    ws.close();
}

async function handleErrorMessage(socketError) {
    showNotification(socketError.message, 'Error')
}

async function handleGameEventMessage(gameEvent) {
    showNotification(gameEvent.description, 'Alert')
    let matches = [...gameEvent.description.matchAll(playerNameExtractor)]
    let playersMentionedInThisEvent = []

    if (matches?.length > 0) {
        for (let match of matches) {
            if (!playersMentionedInThisEvent.includes(match.groups.PlayerName)) { //Only add one entry if a player is mentioned multiple times
                addEvent(currentTurn, match.groups.PlayerName, gameEvent.description)
                saveEventToLocalStorage(match.groups.PlayerName, gameEvent.description)
                playersMentionedInThisEvent.push(match.groups.PlayerName)
            }
        }
    }
    addEvent(currentTurn, 'all', gameEvent.description)
    saveEventToLocalStorage('all', gameEvent.description);

    if(gameEvent.description.includes('died')){
        playRandomDeathSound();
    }
}

async function handleTurnEnd(turnEnd) {
    if (isThisPlayersTurn) {
        thisPlayer = turnEnd.playerCurrentState;
        renderPlayerHand();
        renderStatusEffects();
        clickMode = ClickModes.None;
        document.getElementById("endTurn-button").style.display = '';
        endTurnReminder = setInterval(showNotification, 6000, 'Remember to end your turn!', 'Reminder')

        if(autoTurnEnd && turnEnd.playerCurrentState.hand.length == 0){
            endTurn();
        }
    }
}

async function handleGameOverMessage(messageData) {
    gameHasEnded = true;
    showGameOver();
    let roomCode = JSON.parse(window.localStorage.getItem("efaios-connectionInfo")).roomCode
    document.getElementById('gameover-recap-link').setAttribute('href', `/recap?roomCode=${roomCode}`)
    window.localStorage.removeItem('efaios-connectionInfo');
    window.localStorage.removeItem('efaios-eventlog');
    window.localStorage.removeItem('efaios-playermoved');
}

async function handleGameStateMessage(gameState) {
    thisPlayer = gameState.players?.find(p => p.id == thisPlayer.id)
    isThisPlayersTurn = gameState.currentPlayer == thisPlayer?.id
    gamePlayerList = gameState.players.filter(player => player.team != PlayerTeams.Spectator).map(player => {
        return {
            id: player.id,
            name: player.name,
            isThisPlayersTurn: gameState.currentPlayer == player.id
        }
    })
    
    if (!thisGameStateId) {
        document.getElementById("lobby").style.display = 'none';
        document.getElementById('gameplay').style.display = 'flex';
        thisGameStateId = gameState.id
        initializeEventLog(gameState.players)
        initializeAudioManager();
        clearGrid(true); //Have to remove the viewbox settings from the lobby preview, since it's the same page

        if(thisPlayer.role){
            await fetch(`/api/role?name=${thisPlayer.role}`).then(resp => resp.json()).then(apiObj => {
                roleDescription = apiObj.roleDescription;
            })
        }else{
            thisPlayer.role = 'No Role';
        }

        window.onresize = _ => {
            drawMap(gameState.gameMap)
            handleCanvasResize();
            if (thisPlayer.team != PlayerTeams.Spectator) {
                var playerSpace = document.getElementById(`hex-${thisPlayer.col}-${thisPlayer.row}`)
                playerSpace.setAttribute('tooltip-text', 'You')
                playerSpace.setAttribute('tooltip-color', `var(--space-player)`)
                playerSpace.onmousemove = (event) => showSpaceTooltip(event)
                playerSpace.onmouseleave = (event) => hideSpaceTooltip(event)
                playerSpace.classList.add('player')
            } else {
                renderSpectatorView(gameState)
            }
        }

        autoTurnEnd = gameState.gameMap.gameConfig.modifiers.autoTurnEnd;
    }
    drawMap(gameState.gameMap)
    initializeCanvas();


    document.querySelectorAll('.player').forEach(x => x.classList.remove('player'))
    document.querySelectorAll('.player-human').forEach(x => x.classList.remove('player-human'))
    document.querySelectorAll('.player-alien').forEach(x => x.classList.remove('player-alien'))
    if (thisPlayer.team != PlayerTeams.Spectator) {
        var playerSpace = document.getElementById(`hex-${thisPlayer.col}-${thisPlayer.row}`)
        playerSpace.setAttribute('tooltip-text', 'You')
        playerSpace.setAttribute('tooltip-color', `var(--space-player)`)
        playerSpace.onmousemove = (event) => showSpaceTooltip(event)
        playerSpace.onmouseleave = (event) => hideSpaceTooltip(event)
        playerSpace.classList.add('player')
    } else {
        renderSpectatorView(gameState)
    }

    let playerHasMoved = getPlayerHasMoved()
    if (isThisPlayersTurn && !playerHasMoved) {
        if(showYourTurnNotification){
            audioManager.play('yourturn')
            showNotification('Your Turn', 'Your Turn');
        }else{
            showYourTurnNotification = true;
        }
        clickMode = ClickModes.Moving;
        sendWsMessage(ws, 'getAllowedMoves', {
            gameId: thisGameStateId
        })
    } else {
        clickMode = ClickModes.None;
        if(isThisPlayersTurn){
            document.getElementById("endTurn-button").style.display = ''
        }
    }

    renderTeamCard();
    renderRoleCard();
    renderStatusEffects();
    renderPlayerHand();
    renderTurnOrder();
    renderTurnNumber(gameState.turn, gameState.gameMap.gameConfig.modifiers.numTurns, gameState.gameMap.name);
    renderModifierList(gameState.gameMap.gameConfig.modifiers);
}

async function handleLobbyInfoMessage(messageData) {
    if (!thisPlayer) {
        thisPlayer = messageData.lobbyInfo?.players?.find(p => p.id == messageData.playerID)        
    }else{
        thisPlayer = messageData.lobbyInfo?.players?.find(p => p.id == thisPlayer.id)
    }

    //Only load map preview/config window if the game hasn't started
    if(!(messageData.lobbyInfo?.gameStateId?.length > 0)){
        setConfigFormFromObject(messageData.lobbyInfo.mapConfig);
        loadLobbyMapPreview(messageData.lobbyInfo.mapId);
    }

    const connectionInfo = {
        type: 'rejoin',
        playerId: thisPlayer.id,
        roomCode: messageData.lobbyInfo.roomCode
    }
    window.localStorage.setItem('efaios-connectionInfo', JSON.stringify(connectionInfo))
    
    document.getElementById("lobby-roomCode").innerHTML = `Room Code: ${messageData.lobbyInfo.roomCode}`
    document.getElementById('lobby-mapTitle').innerText = `Map: ${messageData.lobbyInfo.mapName}`

    //Player List Rendering
    var playerList = document.getElementById("lobby-playerList")
    playerList.replaceChildren() //Important: Clear the player list so new players joining don't cause duplicate rendering

    for (let player of messageData.lobbyInfo.players) {
        playerEntry = document.createElement("div")
        playerEntry.innerText = `${player.name}`
        if(player.name === messageData.lobbyInfo.host.name){
            playerEntry.innerText += " (Host)";
        }
        if(player.team === PlayerTeams.Spectator){
            playerEntry.innerText += " (Spectator)"
            playerEntry.style.color = "white"
        }
        playerEntry.style.border = "1px solid black"
        playerEntry.style.margin = '5px'

        playerList.appendChild(playerEntry)
    }

    //Host Controls
    if (thisPlayer?.id?.length > 0 && thisPlayer.id == messageData.lobbyInfo?.host?.id) {
        var startButton = document.getElementById("lobby-startButton")
        startButton.style.display = '';
        startButton.onclick = () => {
            let gameConfig = getGameConfig()
            console.info('starting game with config', gameConfig);
            if (gameConfig.numHumans + 
                gameConfig.numAliens !== 
                messageData.lobbyInfo.players.length -
                Object.keys(gameConfig.teamAssignments).filter(assignment => gameConfig.teamAssignments[assignment] === PlayerTeams.Spectator).length) {
                showNotification("# of Humans + # of Aliens must add up to # of Non-Spectator Players in lobby!", "Error")
                return;
            }
            if(gameConfig.modifiers.unstablePodsMode && gameConfig.modifiers.podUnblockTiming === 0){
                showNotification("If Unstable Pods Mode is enabled and \"After Turn #\" is selected, you must supply a turn number!", "Error")
                return;
            }
            sendWsMessage(ws, 'startGame', getGameConfig())
        }

        var teamAssignmentPlayerList = document.getElementById("team-assignment-player-list");
        teamAssignmentPlayerList.replaceChildren();
        let checkmarkDiv = document.createElement("div");
        checkmarkDiv.classList.add("checkmark");
        for(let player of messageData.lobbyInfo.players){
            playerEntry = document.createElement("fieldset");
            playerEntry.classList.add("player-team-assignment");
            playerEntry.id = `team-assignment-${player.id}`;

            playerLabel = document.createElement("legend");
            playerLabel.innerText = player.name;

            //Random
            optionRandomLabel = document.createElement("label");
            optionRandomLabel.innerText = "Default";
            optionRandomLabel.classList.add('checkbox-container');

            optionRandom = document.createElement("input");
            optionRandom.type = "radio";
            optionRandom.id = `team-assignment-random-${player.id}`;
            optionRandom.name = `team-assignment-${player.id}`;
            optionRandom.value = "";
            optionRandom.setAttribute('checked', true);
                        
            optionRandomLabel.appendChild(optionRandom);
            optionRandomLabel.appendChild(checkmarkDiv.cloneNode());

            //Spectator
            optionSpectatorLabel = document.createElement("label");
            optionSpectatorLabel.innerText = PlayerTeams.Spectator;
            optionSpectatorLabel.classList.add('checkbox-container');

            optionSpectator = document.createElement("input");
            optionSpectator.type = "radio";
            optionSpectator.id = `team-assignment-spectator-${player.id}`;
            optionSpectator.name = `team-assignment-${player.id}`;
            optionSpectator.value = PlayerTeams.Spectator;

            optionSpectatorLabel.appendChild(optionSpectator);
            optionSpectatorLabel.appendChild(checkmarkDiv.cloneNode());

            //Human
            optionHumanLabel = document.createElement("label");
            optionHumanLabel.innerText = PlayerTeams.Human;
            optionHumanLabel.classList.add("checkbox-container");

            optionHuman = document.createElement("input");
            optionHuman.type = "radio";
            optionHuman.id = `team-assignment-human-${player.name}`;
            optionHuman.name = `team-assignment-${player.id}`;
            optionHuman.value = PlayerTeams.Human;

            optionHumanLabel.appendChild(optionHuman);
            optionHumanLabel.appendChild(checkmarkDiv.cloneNode());

            //Alien
            optionAlienLabel = document.createElement("label");
            optionAlienLabel.innerText = PlayerTeams.Alien;
            optionAlienLabel.classList.add("checkbox-container");

            optionAlien = document.createElement("input");
            optionAlien.type = "radio";
            optionAlien.id = `team-assignment-alien-${player.name}`;
            optionAlien.name = `team-assignment-${player.id}`;
            optionAlien.value = PlayerTeams.Alien;
            
            optionAlienLabel.appendChild(optionAlien);
            optionAlienLabel.appendChild(checkmarkDiv.cloneNode());

            playerEntry.appendChild(playerLabel);
            playerEntry.appendChild(optionRandomLabel);
            playerEntry.appendChild(optionSpectatorLabel);
            playerEntry.appendChild(optionHumanLabel);
            playerEntry.appendChild(optionAlienLabel);
            teamAssignmentPlayerList.appendChild(playerEntry)
        }

        var configButton = document.getElementById("lobby-gameConfigButton");
        configButton.style.display = '';
        configButton.onclick = () => {
            showConfig();
        }
    }

    if(thisPlayer?.team == PlayerTeams.Spectator){
        document.getElementById('lobby-joinAsSpectator').innerText = 'Join As Player'
    }else{
        document.getElementById('lobby-joinAsSpectator').innerText = 'Join As Spectator'
    }
}

async function handleMovementResponse(movementEvent) {
    clickMode = ClickModes.None
    thisPlayer.row = movementEvent.newRow;
    thisPlayer.col = movementEvent.newCol;

    //If needed, this can be moved to before updating thisPlayer.row and just search for that row and col instead of querySelectorAll
    document.querySelectorAll('.player').forEach(x => x.classList.remove('player'))
    document.querySelectorAll('.hexfield.potential-move').forEach(x => x.classList.remove('potential-move'))

    var playerSpace = document.getElementById(`hex-${thisPlayer.col}-${thisPlayer.row}`)
    playerSpace.classList.add('player')

    if (thisPlayer.team == PlayerTeams.Alien || thisPlayer.statusEffects.some(se => se.name === "Armed")) {
        showPlayerChoicePopup('attack')
    }
    else{
        var actionToSend = {
            gameId: thisGameStateId,
            action: {
                type: 'Attack',
                turn: {
                    row: -99,
                    col: "!"
                }
            }
        }

        sendWsMessage(ws, 'submitAction', actionToSend);
    }
}

async function handleAvailableMovementMessage(availableMovement) {
    availableMovement.spaces.forEach(space => {
        let spaceElement = document.getElementById(`hex-${space}`)
        if (spaceElement) {
            spaceElement.classList.add("potential-move")

            //The gold stroke won't show up properly on the right and bottom edges because those spaces are later in the HTML
            // and therefore rendered later than this one/on top of this one. To get around this, we'll remove the potential move spaces
            // and then re-add them to the svg, which will put them at the end of the markup i.e. on top
            let svgParent = document.getElementById("polycontainer")
            let spaceText = spaceElement.nextSibling

            svgParent.removeChild(spaceElement)
            svgParent.appendChild(spaceElement)
            svgParent.removeChild(spaceText)
            svgParent.appendChild(spaceText)
        }
    })
}