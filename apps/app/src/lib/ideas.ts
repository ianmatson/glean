import type { Level } from './types';

/** A place to begin when someone doesn't have one. Every word of it can be changed. */
export interface Idea {
  id: string;
  level: Level;
  title: string;
  blurb: string;
  cues?: string[];
  about?: string;
}

export const IDEAS: Idea[] = [
  {
    id: 'reach', level: 'words', title: 'Within reach', blurb: 'Things you can pick up and point to.',
    cues: ['Cup', 'Spoon', 'Water', 'Key', 'Bag', 'Shoe', 'Chair', 'Door', 'Phone', 'Book'],
  },
  {
    id: 'phrases', level: 'words', title: 'First phrases', blurb: 'What you need to keep a conversation going.',
    cues: ['Greeting someone', 'Saying thank you', 'What is this called?', 'Say it again, slowly', 'I don’t understand', 'Asking someone’s name', 'Yes, that’s right', 'Saying goodbye'],
  },
  {
    id: 'people', level: 'words', title: 'People', blurb: 'The people around you, and how you’d speak of them.',
    cues: ['A child', 'A friend', 'Someone older', 'Mother', 'Father', 'Brother', 'Sister', 'A neighbor', 'All of us'],
  },
  {
    id: 'food', level: 'words', title: 'Food and drink', blurb: 'What’s on the table, and what to say about it.',
    cues: ['Something eaten every day', 'Something for a special day', 'Salt', 'Something sweet', 'Something hot', 'I’m hungry', 'It tastes good', 'I’ve had enough'],
  },
  {
    id: 'drink', level: 'routines', title: 'Making something to drink', blurb: 'Start to finish, the way the speaker does it.',
    about: 'Whatever is usual here. Take a picture of each step as it happens.',
    cues: ['Getting everything ready', 'Preparing it', 'Waiting', 'Pouring it', 'Sharing it'],
  },
  {
    id: 'morning', level: 'routines', title: 'Getting ready in the morning', blurb: 'From waking up to leaving the house.',
    about: 'An ordinary morning, for the speaker or for you.',
    cues: ['Waking up', 'Washing', 'Getting dressed', 'Eating something', 'Leaving the house'],
  },
  {
    id: 'visitor', level: 'routines', title: 'A visitor arrives', blurb: 'What people say and do, from the door to goodbye.',
    about: 'What is said matters as much as what is done.',
    cues: ['Someone is at the door', 'Greeting them', 'Asking them to sit', 'Offering something', 'Saying goodbye'],
  },
  {
    id: 'journey', level: 'routines', title: 'Getting from here to there', blurb: 'A way the speaker knows well.',
    about: 'Somewhere they often go. A map or photos of the way will help.',
    cues: ['Setting off', 'Finding the way', 'Something you pass', 'Arriving', 'Coming back'],
  },
  { id: 'yesterday', level: 'stories', title: 'What happened yesterday', blurb: 'One ordinary day, from morning to night.', about: 'Ask about yesterday, starting from when they woke up.' },
  { id: 'photo', level: 'stories', title: 'The story of a photo', blurb: 'Who’s in it, where it was, what happened next.', about: 'Ask the speaker to choose a photo and tell you about it.' },
  { id: 'young', level: 'stories', title: 'When you were young', blurb: 'A place, a person or a day they remember.', about: 'Ask about a place, a person or a day the speaker remembers from when they were young.' },
  { id: 'known', level: 'stories', title: 'A story people know', blurb: 'One they were told, and would tell again.', about: 'Ask for a story the speaker was told and would like to pass on.' },
];
