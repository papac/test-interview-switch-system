// Fichier volontairement fautif : du code de domaine qui dépend de l'ORM. Le
// test d'architecture vérifie que dependency-cruiser le détecte (montré pendant
// la démo).
import { Entity } from 'typeorm';

export const forbidden = Entity;
