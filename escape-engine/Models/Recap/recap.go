package Recap

import (
	"encoding/json"
	"escape-api/LogUtil"
	"fmt"
	"log"
	"os"
	"slices"
	"sync"
	"time"
)

const (
	Stat_TurnsAlive      = "Turns Alive"
	Stat_TurnsAsHuman    = "Turns as a Human"
	Stat_TurnsAsAnAlien  = "Turns as an Alien"
	Stat_TimesAttacking  = "Times Attacking"
	Stat_TimesAttacked   = "Times Attacked"
	Stat_RedCardsDrawn   = "Red Cards Drawn"
	Stat_GreenCardsDrawn = "Green Cards Drawn"
	Stat_WhiteCardsDrawn = "White Cards Drawn"
	Stat_SafeSectors     = "Safe Sectors Entered"
	Stat_ItemsGained     = "Items Gained"
	Stat_ItemsUsed       = "Items Used"
	Stat_TimesTargeted   = "Times Targeted by Other Players' Items"
)

var AllStats = []string{
	Stat_TurnsAlive,
	Stat_TurnsAsHuman,
	Stat_TurnsAsAnAlien,
	Stat_TimesAttacking,
	Stat_TimesAttacked,
	Stat_RedCardsDrawn,
	Stat_GreenCardsDrawn,
	Stat_WhiteCardsDrawn,
	Stat_SafeSectors,
	Stat_ItemsGained,
	Stat_ItemsUsed,
	Stat_TimesTargeted,
}

// Used to generate a player's initial stats, ensuring every stat is represented and in the proper order
func NewStatsMap() map[string]int {
	toReturn := make(map[string]int, len(AllStats))
	for _, statName := range AllStats {
		toReturn[statName] = 0
	}

	return toReturn
}

type Recap struct {
	GameStateId string        `json:"gameStateId"`
	MapName     string        `json:"mapName"`
	Players     []PlayerRecap `json:"players"`
}

type PlayerRecap struct {
	PlayerId   string         `json:"playerId"`
	PlayerName string         `json:"playerName"`
	PlayerTeam string         `json:"playerTeam"`
	PlayerRole string         `json:"playerRole"`
	Turns      map[int]string `json:"turns"`
	Stats      map[string]int `json:"stats"`
}

var recapFileMutex = sync.Mutex{}

func SaveRecapToFs(recap Recap) (Recap, error) {
	funcLogPrefix := "==SaveRecapToFs=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix("ESCAPE-ENGINE", "Recap")
	asJson, err := json.Marshal(recap)
	if err != nil {
		LogUtil.LogError(funcLogPrefix, err)
		return recap, err
	}

	filename := "recap_" + recap.GameStateId + ".json"

	f, err := os.Create(fmt.Sprintf("./recaps/%s", filename))
	if err != nil {
		log.Printf("%s Ran into unrecoverable error trying to save recap to filesystem", funcLogPrefix)
		f.Close()
		return recap, err
	}
	_, err = f.Write(asJson)
	f.Close()
	if err != nil {
		LogUtil.LogError(funcLogPrefix, err)
		return recap, err
	}

	//Kick off goroutine clearing out unused recaps
	go clearOutOldFiles("./recaps/")

	return recap, nil
}

func GetRecapFromFs(gameStateId string) (Recap, error) {
	funcLogPrefix := "==GetRecapFromFs=="
	defer LogUtil.EnsureLogPrefixIsReset()
	LogUtil.SetLogPrefix("ESCAPE-ENGINE", "Recap")

	log.Printf("%s Getting recap from FS with GameStateId == {%s}", funcLogPrefix, gameStateId)
	data, err := os.ReadFile(fmt.Sprintf("./recaps/recap_%s.json", gameStateId))
	if err != nil {
		LogUtil.LogError(funcLogPrefix, err)
		return Recap{}, err
	}

	parsed := Recap{}

	err = json.Unmarshal(data, &parsed)
	if err != nil {
		LogUtil.LogError(funcLogPrefix, err)
		return parsed, err
	}

	return parsed, nil
}

func AddDataToRecap(gameStateId string, playerId string, turnNumber int, turnDescription string) {
	funcLogPrefix := "==AddDataToRecap=="
	recapFileMutex.Lock()
	recap, err := GetRecapFromFs(gameStateId)
	if err != nil {
		LogUtil.LogError(funcLogPrefix, err)
	}

	if indexToAddTo := slices.IndexFunc(recap.Players, func(p PlayerRecap) bool { return p.PlayerId == playerId }); indexToAddTo != -1 {
		if recap.Players[indexToAddTo].Turns[turnNumber] != "" {
			recap.Players[indexToAddTo].Turns[turnNumber] += fmt.Sprintf(", %s", turnDescription)
		} else {
			recap.Players[indexToAddTo].Turns[turnNumber] = turnDescription
		}

		SaveRecapToFs(recap)
	}
	recapFileMutex.Unlock()
}

func IncrementStat(gameStateId string, playerId string, statName string) {
	funcLogPrefix := "==IncrementStat=="
	recapFileMutex.Lock()
	recap, err := GetRecapFromFs(gameStateId)
	if err != nil {
		LogUtil.LogError(funcLogPrefix, err)
	}

	if indexToAddTo := slices.IndexFunc(recap.Players, func(p PlayerRecap) bool { return p.PlayerId == playerId }); indexToAddTo != -1 {
		if _, exists := recap.Players[indexToAddTo].Stats[statName]; !exists {
			recap.Players[indexToAddTo].Stats[statName] = 0
		}
		recap.Players[indexToAddTo].Stats[statName] += 1

		SaveRecapToFs(recap)
	}
	recapFileMutex.Unlock()
}

func clearOutOldFiles(directory string) {
	files, _ := os.ReadDir(directory)
	for _, file := range files {
		fullFileName := directory + file.Name()
		stats, _ := os.Stat(fullFileName)
		expirationTime := stats.ModTime().AddDate(0, 0, 7)
		if time.Now().After(expirationTime) {
			os.Remove(fullFileName)
		}
	}
}
