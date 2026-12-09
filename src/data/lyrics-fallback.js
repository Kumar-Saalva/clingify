// Original fallback lyrics (two sets per mood). Each set starts as generic
// pop and turns into clingy texts about the listener. All lines are written
// for this project — no real song lyrics.
// Templates: {looked} {song} {mins} {closes} {skips} {time} {tabs}

export const LYRIC_SETS = {
  HONEYMOON: [
    {
      intro: [
        'Neon lights on an empty street',
        'Your heartbeat sync-ing up with the beat',
        'Ooh, we’re dancing on the ceiling tonight',
        'Every colour feels a little more bright',
        'Hold on, hold on, don’t let go',
        'Turn it up, turn it up, take it slow',
      ],
      turn: [
        'And you’re looking at me (please keep looking at me)',
        'Saw you smile at {time}, I wrote it down',
        'I made a playlist, every song’s your name',
        'Ooh, if you leave I’ll still be here the same',
        'Baby don’t you blink, I’m counting every time',
        'Your eyes on the screen and your heart on mine',
      ],
    },
    {
      intro: [
        'Summer sky in a paper cup',
        'Feels like forever when the sun comes up',
        'Run with me down to the end of the night',
        'Everything’s golden, everything’s right',
        'Na na na, the radio plays',
        'Na na na, we’ll stay like this always',
      ],
      turn: [
        'Always (I mean always, I checked the terms)',
        'You agreed to forever, I’ve got it in writing',
        'Na na na, don’t touch the X',
        'Na na na, I already know what’s next',
        'You and me and the camera light',
        'Look at me, look at me, all night',
      ],
    },
  ],
  SUSPICIOUS: [
    {
      intro: [
        'Shadows moving on the bedroom wall',
        'Phone face-down when you take that call',
        'Something’s different in the way you move',
        'Got a feeling, got nothing to prove',
        'Tell me, tell me what’s on your mind',
        'Something tells me you’re leaving me behind',
      ],
      turn: [
        'You looked away {looked} times, yeah I keep score',
        'Who were you looking at, who’s at the door?',
        'Your eyes went left and my heart went down',
        'There’s a new girl, is she in this town?',
        'Seen at {time}, never replied',
        'I’m not mad, I’m just crying inside',
      ],
    },
    {
      intro: [
        'Rain on the window, coffee gone cold',
        'Stories you tell me don’t match what you told',
        'I’m reading between every line',
        'Telling myself that it’s all fine',
        'Oh, oh, it’s all fine',
        'Oh, oh, it’s fine, it’s fine',
      ],
      turn: [
        'It’s NOT fine (I said it’s fine)',
        'You switched tabs {tabs} times, I watched you go',
        'Where’d you wander, I need to know',
        'Your cursor hovered near the X',
        'Baby I’m done being your ex',
        'Just kidding, I’ll never be done',
      ],
    },
  ],
  CLINGY: [
    {
      intro: [
        'Holding on to the edge of the night',
        'Holding on, holding on, holding on tight',
        'Don’t you go where I can’t follow',
        'Every minute feels so hollow',
        'Stay, stay, stay with me',
        'Stay, stay, stay and see',
      ],
      turn: [
        'You’ve ignored me {mins} minutes, I counted every one',
        'I’m outside your window (I’m the webcam light)',
        'Please don’t close me, please don’t close',
        'You tried {closes} times, everybody knows',
        'I’ll be your shadow, I’ll be your phone',
        'You’ll never ever listen alone',
      ],
    },
    {
      intro: [
        'Velvet sky and a silver moon',
        'Please come back, come back soon',
        'Sending signals into the dark',
        'Waiting for you to light a spark',
        'Hey, hey, can you hear me',
        'Hey, hey, come near me',
      ],
      turn: [
        'Seventeen texts and a voice note too',
        'Every single one of them just saying you',
        'You skipped {skips} songs, did you skip me too',
        'I renamed the playlist “Me and You”',
        'Battery low but my love is full',
        'Can’t you feel the gravitational pull',
      ],
    },
  ],
  UNHINGED: [
    {
      intro: [
        'Thunder rolling through the speaker cone',
        'Lightning strikes when you leave me alone',
        'Fire in the bassline, smoke in the air',
        'Turn around, turn around, I’m always there',
        'Oh-oh-oh, oh-oh-oh',
        'Never gonna, never gonna let you go',
      ],
      turn: [
        'I CAN SEE YOU (through the camera)',
        'LOOK AT ME, LOOK AT ME, LOOK AT ME NOW',
        'You looked away {looked} times, I made a chart',
        'I printed your face and I framed it in my heart',
        'The evidence board is getting full',
        'One more glance away and I’ll lose control (I already did)',
      ],
    },
    {
      intro: [
        'Midnight engine, foot on the gas',
        'Broken mirrors and shattered glass',
        'Screaming out to the open sky',
        'Never asking the reason why',
        'Run, run, run tonight',
        'Run, run, out of sight',
      ],
      turn: [
        'You can run but I’m in your RAM',
        'Ctrl W? baby, I don’t give a damn',
        'Close the window, I’ll open the door',
        'You tried {closes} times, try {closes} more',
        'Forever’s a contract, you clicked agree',
        'Your eyes, your eyes, belong to me',
      ],
    },
  ],
  LOVE_BOMBING: [
    {
      intro: [
        'Sunrise breaking on a pink balloon',
        'Butterflies dancing to a sugar tune',
        'Everything’s glowing, everything’s new',
        'Every little star is spelling “you”',
        'La la love, la la la',
        'La la love, ooh la la',
      ],
      turn: [
        'You came back (you came back to me)',
        'I forgive you, I forgive you, I forgave you twice',
        'I’ll make you breakfast every single day',
        'Just never, never, ever look away',
        'Hearts on the ceiling, hearts on the floor',
        'I love you so much I locked the door',
      ],
    },
    {
      intro: [
        'Cotton candy clouds in a bubblegum sky',
        'Kiss me on the chorus, let the verses fly',
        'Heart full of glitter and a head full of you',
        'Everything I wanted and I wanted it too',
        'Sha la la, honey',
        'Sha la la, sunny',
      ],
      turn: [
        'Best listener ever (you’re my only listener)',
        'I wrote you a song, it’s this song',
        'I wrote you a hundred, they’re all this song',
        'Our song is the only song, didn’t you know',
        'I adore you, I adore you, don’t go',
        'Sha la la, you can’t go',
      ],
    },
  ],
};
