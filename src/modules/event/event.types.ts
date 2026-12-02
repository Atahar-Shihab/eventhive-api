export interface EventRecord {
  id: number;
  title: string;
  description: string;
  category: string;
  date: Date;
  location: string;
  total_seats: number;
  available_seats: number;
  price: string;
  organizer_id: number;
  created_at: Date;
  updated_at: Date;
}

export interface EventWithOrganizer extends EventRecord {
  organizer: {
    id: number;
    name: string;
    email: string;
  };
}

export interface CreateEventInput {
  title: string;
  description: string;
  category: string;
  date: string;
  location: string;
  total_seats: number;
  price: number;
}

export interface UpdateEventInput {
  title?: string;
  description?: string;
  category?: string;
  date?: string;
  location?: string;
  total_seats?: number;
  price?: number;
}
