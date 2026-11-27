// Fixture volontairement fautive : un fichier de domaine qui dépend de l'ORM.
// Le test d'architecture vérifie que dependency-cruiser la détecte (démonstration en restitution).
import { Entity } from 'typeorm';

export const forbidden = Entity;
