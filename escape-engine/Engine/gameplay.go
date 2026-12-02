package Engine

import (
	"encoding/json"
	"escape-api/LogUtil"
	"escape-engine/Models"
	"escape-engine/Models/Actions"
	"escape-engine/Models/GameConfig"
	"escape-engine/Models/Recap"
	"fmt"
	"log"
	"maps"
	"math/rand"
	"slices"
)

// Given an id to a Game defition, constructs and returns an initial GameState for it. This is essentially
// how to start the game
func GetInitialGameState(roomCode string, gameConfig GameConfig.GameConfig) (Models.GameState, error) {
	funcLogPrefix := "==GetInitialGameState=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix(ModuleLogPrefix, PackageLogPrefix)

	gameState := Models.GameState{}

	lobby, err := GetLobbyFromFs(roomCode)
	if err != nil {
		LogError(funcLogPrefix, err)
		return gameState, err
	}

	//Check if the lobby is already started.
	if lobby.Status == Models.LobbyStatus_InProgress {
		err := fmt.Errorf("tried to start game, but Lobby {%s} has been marked as In Progress and has a GameStateId == {%s}", lobby.RoomCode, lobby.GameStateId)
		LogError(funcLogPrefix, err)
		return gameState, err
	}

	mapDef, err := GetMapFromDB(lobby.MapId)
	if err != nil {
		LogError(funcLogPrefix, err)
		return gameState, err
	}

	gameState.GameMap = mapDef
	gameState.GameMap.GameConfig = gameConfig

	gameState.Players = []Models.Player{}

	for _, element := range lobby.Players {
		gameState.Players = append(gameState.Players, Models.Player{
			Id:   element.Id,
			Name: element.Name,
			Team: element.Team,
			//Using -99 to avoid any weird cases where that player might be close enough to get onto the Map
			Row:           -99,
			Col:           "!",
			Role:          "",
			StatusEffects: []Models.StatusEffect{},
			Hand:          []Models.Card{},
		})
	}

	gameState.Turn = 1
	gameState.Deck = []Models.Card{}
	gameState.DiscardPile = []Models.Card{}

	assignCards(&gameState, gameConfig.ActiveCards)
	assignTeams(&gameState)
	if err := assignRoles(&gameState, gameConfig.ActiveRoles, gameConfig.RequiredRoles); err != nil {
		LogError(funcLogPrefix, err)
		return gameState, err
	}

	assignStartingPositions(&gameState, &mapDef)

	Models.HandleEscapePodBlocking(&gameState)

	slices.SortFunc(gameState.Players, func(p1 Models.Player, p2 Models.Player) int { return rand.Intn(100) - rand.Intn(100) })
	firstNonSpectatorPlayer := slices.IndexFunc(gameState.Players, func(player Models.Player) bool { return player.Team != Models.PlayerTeam_Spectator })
	if firstNonSpectatorPlayer == -1 {
		err := fmt.Errorf("There are no non-spectator players to assign first turn to")
		LogError(funcLogPrefix, err)
		return gameState, err
	}
	gameState.CurrentPlayer = gameState.Players[firstNonSpectatorPlayer].Id

	gameState, err = SaveGameStateToFs(gameState)
	if err != nil {
		LogError(funcLogPrefix, err)
		return gameState, err
	}

	//Mark the lobby as started and fill in GameStateId
	lobby.GameStateId = gameState.Id
	lobby.Status = Models.LobbyStatus_InProgress
	_, err = SaveLobbyToFs(lobby)
	if err != nil {
		LogError(funcLogPrefix, err)
		return gameState, err
	}

	//Create the recap object
	go createInitialRecap(gameState)

	return gameState, nil
}

func EndGame(roomCode string, playerId string) error {
	funcLogPrefix := "==EndGame=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix(ModuleLogPrefix, PackageLogPrefix)

	lobby, err := GetLobbyFromFs(roomCode)
	if err != nil {
		LogError(funcLogPrefix, err)
		return err
	}

	//Make sure that A) this player is the host and therefore allowed to end the game, and B) this game isn't already ended

	if lobby.Host.Id != playerId {
		return fmt.Errorf("player trying to end game is not host of lobby")
	}

	if lobby.Status == Models.LobbyStatus_Ended {
		return fmt.Errorf("game has already been marked as ended")
	}

	//Mark Game as ended and resave
	lobby.Status = Models.LobbyStatus_Ended

	_, err = SaveLobbyToFs(lobby)

	//Return any error that occurred during saving, if any
	return err
}

func MarkLobbyAsEnded(roomCode string) error {
	funcLogPrefix := "==MarkLobbyAsEnded=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix(ModuleLogPrefix, PackageLogPrefix)
	log.Printf("%s marking lobby as ended", funcLogPrefix)

	lobby, err := GetLobbyFromFs(roomCode)
	if err != nil {
		LogError(funcLogPrefix, err)
		return err
	}

	if lobby.Status == Models.LobbyStatus_Ended {
		return fmt.Errorf("game has already been marked as ended")
	}

	//Mark Game as ended and resave
	lobby.Status = Models.LobbyStatus_Ended

	_, err = SaveLobbyToFs(lobby)

	//Return any error that occurred during saving, if any
	return err
}

func SwitchPlayerSpectating(roomCode string, playerId string, isSpectating bool) (Models.Lobby, error) {
	funcLogPrefix := "==SwitchPlayerSpectating=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix(ModuleLogPrefix, PackageLogPrefix)

	lobby, err := GetLobbyFromFs(roomCode)
	if err != nil {
		LogError(funcLogPrefix, err)
		return Models.Lobby{}, err
	}

	playerIndexToSwitch := slices.IndexFunc(lobby.Players, func(p Models.Player) bool { return p.Id == playerId })
	if playerIndexToSwitch == -1 {
		err := fmt.Errorf("could not find requested player with ID == %s", playerId)
		LogError(funcLogPrefix, err)
		return Models.Lobby{}, err
	}

	if isSpectating {
		lobby.Players[playerIndexToSwitch].Team = Models.PlayerTeam_Spectator
	} else {
		lobby.Players[playerIndexToSwitch].Team = ""
	}

	_, err = SaveLobbyToFs(lobby)

	return lobby, err
}

func SubmitAction(gameId string, action Actions.SubmittedAction) ([]Models.WebsocketMessageListItem, error) {
	funcLogPrefix := "==SubmitAction=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix(ModuleLogPrefix, PackageLogPrefix)

	gameState, err := GetGameStateFromFs(gameId)
	if err != nil {
		LogError(funcLogPrefix, err)
		return []Models.WebsocketMessageListItem{}, err
	}

	messages := []Models.WebsocketMessageListItem{}

	switch action.Type {
	case Actions.Action_Attack:
		turn := Actions.Attack{}
		err := json.Unmarshal(action.Turn, &turn)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		var result any = nil
		if turn.IsAttacking() {
			result, err = turn.Execute(&gameState, action.PlayerId)
			messages = append(messages, Models.WebsocketMessageListItem{
				Message: Models.WebsocketMessage{
					Type: Models.WebsocketMessage_GameEvent,
					Data: result,
				},
				ShouldBroadcast: true,
			})
			messages = append(messages, Models.WebsocketMessageListItem{
				Message: Models.WebsocketMessage{
					Type: Models.WebsocketMessage_TurnEnd,
					Data: Models.TurnEnd{
						PlayerCurrentState: *gameState.GetCurrentPlayer(),
					},
				},
				ShouldBroadcast: false,
			})
		} else {
			// Cards are weird to deal with. You should only draw a card if you're in a dangerous sector,
			// so DrawCard will check where you are and set the type to Card_NoCard if so. In that case,
			// everyone should be told the player has moved into a safe sector, effectively skipping over
			// the Noise phase of their turn
			cardEvent, er := Actions.DrawCard(&gameState, action.PlayerId)
			err = er
			if cardEvent.Type == Models.Card_NoCard {

				actingPlayer := gameState.GetCurrentPlayer()

				if gameState.GameMap.Spaces[actingPlayer.GetSpaceMapKey()].Type != Models.Space_Pod {
					messages = append(messages, Models.WebsocketMessageListItem{
						Message: Models.WebsocketMessage{
							Type: Models.WebsocketMessage_GameEvent,
							Data: Models.GameEvent{
								Row:         -99,
								Col:         "!",
								Description: fmt.Sprintf("Player '%s' is in a safe sector", actingPlayer.Name),
							},
						},
						ShouldBroadcast: true,
					})
					go Recap.AddDataToRecap(gameId, action.PlayerId, gameState.Turn, "In a Safe Sector")
				}
				messages = append(messages, Models.WebsocketMessageListItem{
					Message: Models.WebsocketMessage{
						Type: Models.WebsocketMessage_TurnEnd,
						Data: Models.TurnEnd{
							PlayerCurrentState: *gameState.GetCurrentPlayer(),
						},
					},
					ShouldBroadcast: false,
				})
			} else {
				messages = append(messages, Models.WebsocketMessageListItem{
					Message: Models.WebsocketMessage{
						Type: Models.WebsocketMessage_Card,
						Data: cardEvent,
					},
					ShouldBroadcast: false,
				})
			}
		}

		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}
	case Actions.Action_Movement:
		turn := Actions.Movement{}
		err := json.Unmarshal(action.Turn, &turn)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		result, err := turn.Execute(&gameState, action.PlayerId)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		messages = append(messages, Models.WebsocketMessageListItem{
			Message: Models.WebsocketMessage{
				Type: Models.WebsocketMessage_MovementResponse,
				Data: result,
			},
			ShouldBroadcast: false,
		})
	case Actions.Action_Noise:
		turn := Actions.Noise{}
		err := json.Unmarshal(action.Turn, &turn)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		result, err := turn.Execute(&gameState, action.PlayerId)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		messages = append(messages, Models.WebsocketMessageListItem{
			ShouldBroadcast: true,
			Message: Models.WebsocketMessage{
				Type: Models.WebsocketMessage_GameEvent,
				Data: result,
			},
		})

		messages = append(messages, Models.WebsocketMessageListItem{
			Message: Models.WebsocketMessage{
				Type: Models.WebsocketMessage_TurnEnd,
				Data: Models.TurnEnd{
					PlayerCurrentState: *gameState.GetCurrentPlayer(),
				},
			},
			ShouldBroadcast: false,
		})

	case Actions.Action_EndTurn:
		turn := Actions.EndTurn{}
		err := json.Unmarshal(action.Turn, &turn)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		event, err := turn.Execute(&gameState, action.PlayerId)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		if event != nil {
			messages = append(messages, Models.WebsocketMessageListItem{
				Message: Models.WebsocketMessage{
					Type: Models.WebsocketMessage_GameEvent,
					Data: event,
				},
				ShouldBroadcast: true,
			})
		}

		messages = append(messages, Models.WebsocketMessageListItem{
			Message: Models.WebsocketMessage{
				Type: Models.WebsocketMessage_GameState,
				Data: gameState,
			},
			ShouldBroadcast: true,
		})

	case Actions.Action_PlayCard:
		turn := Actions.PlayCard{}
		if err := json.Unmarshal(action.Turn, &turn); err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		event, err := turn.Execute(&gameState, action.PlayerId)
		if err != nil {
			LogError(funcLogPrefix, err)
			return messages, err
		}

		messages = append(messages, Models.WebsocketMessageListItem{
			Message: Models.WebsocketMessage{
				Type: Models.WebsocketMessage_GameEvent,
				Data: event,
			},
			ShouldBroadcast: true,
		})

		messages = append(messages, Models.WebsocketMessageListItem{
			Message: Models.WebsocketMessage{
				Type: Models.WebsocketMessage_GameState,
				Data: gameState,
			},
			ShouldBroadcast: true,
		})
	}

	//Automatically end the game when there are no humans left
	numHumansLeft := 0
	for _, player := range gameState.Players {
		if player.Team == Models.PlayerTeam_Human {
			numHumansLeft++
		}
	}

	if numHumansLeft == 0 {
		messages = append(messages, Models.WebsocketMessageListItem{
			Message: Models.WebsocketMessage{
				Type: Models.WebsocketMessage_GameOver,
				Data: Models.GameOver{},
			},
			ShouldBroadcast: true,
		})
	}

	//Re-save gamestate
	_, err = SaveGameStateToFs(gameState)
	if err != nil {
		LogError(funcLogPrefix, err)
		return messages, err
	}

	return messages, nil
}

func GetPlayerAllowedMoves(gameId string, playerId string) ([]string, error) {
	funcLogPrefix := "==GetPlayerAllowedMoves=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix(ModuleLogPrefix, PackageLogPrefix)

	gameState, err := GetGameStateFromFs(gameId)
	if err != nil {
		LogError(funcLogPrefix, err)
		return []string{}, err
	}

	allowedMoves := Actions.GetPotentialMoves(&gameState, gameState.CurrentPlayer)
	return allowedMoves, nil
}

// #region Helper Functions

// Assigns teams randomly to all players in the GameState. If a player cannot be assigned for any reason, they are assigned as a spectator
func assignTeams(gameState *Models.GameState) {
	log.Println("Assigning teams")
	humansToAssign, aliensToAssign := gameState.GameMap.GameConfig.NumHumans, gameState.GameMap.GameConfig.NumAliens

	//Manual team assignment
	for playerId, team := range gameState.GameMap.GameConfig.TeamAssignments {
		requestedPlayerIndex := slices.IndexFunc(gameState.Players, func(player Models.Player) bool { return player.Id == playerId })
		if requestedPlayerIndex == -1 {
			log.Printf("Player with ID == {%s} was assigned to \"%s\" team, but that player could not be found. Skipping...\n", playerId, team)
			continue
		}

		switch team {
		case Models.PlayerTeam_Alien, Models.PlayerTeam_Human, Models.PlayerTeam_Spectator:
			gameState.Players[requestedPlayerIndex].Team = team
			log.Printf("Player %s was successfully manually assigned to %s team\n", gameState.Players[requestedPlayerIndex].Name, team)
		default:
			log.Printf("Player with ID == {%s} was assigned to \"%s\" team, but that team could not be found. Skipping...\n", playerId, team)
		}
	}

	for index := range gameState.Players {
		log.Printf("Performing random team assignment for player %s\n", gameState.Players[index].Name)
		//Check if the host has already assigned this player a team
		if gameState.Players[index].Team != "" {
			switch gameState.Players[index].Team {
			case Models.PlayerTeam_Human:
				humansToAssign--
			case Models.PlayerTeam_Alien:
				aliensToAssign--
			}
			log.Printf("Player was already assigned to %s team, skipping random assignment\n", gameState.Players[index].Team)
			continue
		}

		if humansToAssign == 0 && aliensToAssign == 0 { //No team slots left, must be spectator
			gameState.Players[index].Team = Models.PlayerTeam_Spectator
		} else if humansToAssign == 0 && aliensToAssign != 0 { //No human slots left, must be alien
			gameState.Players[index].Team = Models.PlayerTeam_Alien
		} else if aliensToAssign == 0 && humansToAssign != 0 { //No alien slots left, must be human
			gameState.Players[index].Team = Models.PlayerTeam_Human
		} else {
			if rand.Intn(2) == 0 {
				gameState.Players[index].Team = Models.PlayerTeam_Human
				humansToAssign--
			} else {
				gameState.Players[index].Team = Models.PlayerTeam_Alien
				aliensToAssign--
			}
		}
		log.Printf("Player %s was assigned to %s team\n", gameState.Players[index].Name, gameState.Players[index].Team)
	}
}

// Assigns a random valid starting position to each Player from the pool of start spaces assigned to each team
func assignStartingPositions(gameState *Models.GameState, gameMap *Models.GameMap) {
	log.Println("Assigning starting postitions")
	humanStarts, alienStarts := gameMap.GetSpacesOfType(Models.Space_HumanStart), gameMap.GetSpacesOfType(Models.Space_AlienStart)
	for index, player := range gameState.Players {
		if gameState.GameMap.GameConfig.Modifiers.InfestedPodsMode && player.Team == Models.PlayerTeam_Alien {
			podSectors := gameMap.GetSpacesOfType(Models.Space_Pod)
			startingSpace := podSectors[rand.Intn(len(podSectors))]

			gameState.Players[index].Row, gameState.Players[index].Col = startingSpace.Row, startingSpace.Col
			continue
		}

		if gameState.GameMap.GameConfig.Modifiers.ScatterMode {
			validSpaces := gameMap.GetSpacesOfType(Models.Space_AlienStart, Models.Space_HumanStart, Models.Space_Dangerous, Models.Space_Safe)
			startingSpace := validSpaces[rand.Intn(len(validSpaces))]

			gameState.Players[index].Row, gameState.Players[index].Col = startingSpace.Row, startingSpace.Col
			continue
		}

		if player.Team == Models.PlayerTeam_Human && player.Role != Models.Role_Psychologist {
			startingSpace := humanStarts[rand.Intn(len(humanStarts))]

			gameState.Players[index].Row, gameState.Players[index].Col = startingSpace.Row, startingSpace.Col
		} else if player.Team == Models.PlayerTeam_Alien || player.Role == Models.Role_Psychologist {
			startingSpace := alienStarts[rand.Intn(len(alienStarts))]

			gameState.Players[index].Row, gameState.Players[index].Col = startingSpace.Row, startingSpace.Col
		} else if player.Team == Models.PlayerTeam_Spectator {
			gameState.Players[index].Row, gameState.Players[index].Col = -99, "!"
		}
	}
}

func assignRoles(gameState *Models.GameState, activeRoles map[string]int, requiredRoles map[string]int) error {
	log.Println("Assigning roles")
	humanPlayers := gameState.GetHumanPlayers()
	alienPlayers := gameState.GetAlienPlayers()

	for (len(humanPlayers) > 0 || len(alienPlayers) > 0) && len(requiredRoles) > 0 {
		maps.DeleteFunc(requiredRoles, func(name string, num int) bool { return num == 0 })
		for roleName := range requiredRoles {
			var playerListToAssignFrom []Models.Player

			if Models.RoleTeams[roleName] == Models.PlayerTeam_Human {
				playerListToAssignFrom = humanPlayers
			} else if Models.RoleTeams[roleName] == Models.PlayerTeam_Alien {
				playerListToAssignFrom = alienPlayers
			}

			if len(playerListToAssignFrom) == 0 {
				return fmt.Errorf("too many required roles for Team %s", Models.RoleTeams[roleName])
			}

			playerToAssign_Copy := playerListToAssignFrom[rand.Intn(len(playerListToAssignFrom))]

			if Models.RoleAssigners[roleName] == nil {
				LogError("AssignRoles", fmt.Errorf("ryan forgot to add the assigner for %s to the RoleAssigners", roleName))
			}

			Models.RoleAssigners[roleName](&gameState.Players[slices.IndexFunc(gameState.Players, func(p Models.Player) bool { return p.Id == playerToAssign_Copy.Id })])

			if Models.RoleTeams[roleName] == Models.PlayerTeam_Human {
				humanPlayers = slices.DeleteFunc(playerListToAssignFrom, func(p Models.Player) bool { return p.Id == playerToAssign_Copy.Id })
			} else if Models.RoleTeams[roleName] == Models.PlayerTeam_Alien {
				alienPlayers = slices.DeleteFunc(playerListToAssignFrom, func(p Models.Player) bool { return p.Id == playerToAssign_Copy.Id })
			}

			requiredRoles[roleName]--
			if requiredRoles[roleName] <= 0 {
				delete(requiredRoles, roleName)
			}
			if _, exists := activeRoles[roleName]; exists {
				activeRoles[roleName]--
			}
		}
	}

	for (len(humanPlayers) > 0 || len(alienPlayers) > 0) && len(activeRoles) > 0 {
		maps.DeleteFunc(activeRoles, func(name string, num int) bool { return num == 0 })
		if len(activeRoles) == 0 {
			break
		}
		roleName, _ := Models.GetRandomMapPair(activeRoles)

		var playerListToAssignFrom []Models.Player

		if Models.RoleTeams[roleName] == Models.PlayerTeam_Human {
			playerListToAssignFrom = humanPlayers
		} else if Models.RoleTeams[roleName] == Models.PlayerTeam_Alien {
			playerListToAssignFrom = alienPlayers
		}

		if len(playerListToAssignFrom) == 0 { //If we can't assign this role, delete it so we don't keep checking it
			delete(activeRoles, roleName)
			continue
		}

		playerToAssign_Copy := playerListToAssignFrom[rand.Intn(len(playerListToAssignFrom))]

		Models.RoleAssigners[roleName](&gameState.Players[slices.IndexFunc(gameState.Players, func(p Models.Player) bool { return p.Id == playerToAssign_Copy.Id })])

		if Models.RoleTeams[roleName] == Models.PlayerTeam_Human {
			humanPlayers = slices.DeleteFunc(playerListToAssignFrom, func(p Models.Player) bool { return p.Id == playerToAssign_Copy.Id })
		} else if Models.RoleTeams[roleName] == Models.PlayerTeam_Alien {
			alienPlayers = slices.DeleteFunc(playerListToAssignFrom, func(p Models.Player) bool { return p.Id == playerToAssign_Copy.Id })
		}

		activeRoles[roleName]--
		if activeRoles[roleName] <= 0 {
			delete(activeRoles, roleName)
		}
	}

	return nil
}

func assignCards(gameState *Models.GameState, activeCards map[string]int) {
	for card, num := range activeCards {
		switch card {
		case "Red Card":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewRedCard())
			}
		case "Green Card":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewGreenCard())
			}
		case "White Card":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewWhiteCard())
			}
		case "Adrenaline":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewAdrenaline())
			}
		case "Mutation":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewMutation())
			}
		case "Teleport":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewTeleport())
			}
		case "Clone":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewClone())
			}
		case "Defense":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewDefense())
			}
		case "Spotlight":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewSpotlight())
			}
		case "Sedatives":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewSedatives())
			}
		case "Sensor":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewSensor())
			}
		case "Cat":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewCat())
			}
		case "Attack":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewAttackCard())
			}
		case "Unstable Teleporter":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewUnstableTeleporter())
			}
		case "Hiding Spot":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewHidingSpot())
			}
		case "Cloaking Device":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewCloakingDevice())
			}
		case "Engineering Manual":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewEngineeringManual())
			}
		case "Noisemaker":
			for range num {
				gameState.Deck = append(gameState.Deck, Models.NewNoisemaker())
			}
		}
	}
}

func createInitialRecap(gameState Models.GameState) {
	recap := Recap.Recap{
		GameStateId: gameState.Id,
		MapName:     gameState.GameMap.Name,
	}
	for _, player := range gameState.Players {
		if player.Team != Models.PlayerTeam_Spectator {
			recap.Players = append(recap.Players, Recap.PlayerRecap{
				PlayerId:   player.Id,
				PlayerName: player.Name,
				PlayerTeam: player.Team,
				PlayerRole: player.Role,
				Turns:      map[int]string{},
				Stats:      Recap.NewStatsMap(),
			})
		}
	}

	Recap.SaveRecapToFs(recap)

	for _, player := range gameState.Players {
		if player.Team != Models.PlayerTeam_Spectator {
			go Recap.AddDataToRecap(gameState.Id, player.Id, 0, fmt.Sprintf("Started in [%s-%d]", player.Col, player.Row))
		}
	}
}

//#endregion
