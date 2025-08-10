require("dotenv").config();
const express = require("express");
const cors = require("cors");
const app = express();
const port = process.env.PORT || 3000;
const admin = require("firebase-admin");
const decoded = Buffer.from(process.env.FB_SERVICE_KEY, 'base64').toString('utf8');
const serviceAccount = JSON.parse(decoded);
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");

// middleware
app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.jr1qtie.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});
// Firebase Admin
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// Token Verify Middleware
const verifyFirebaseToken = async (req, res, next) => {
  const authHeader = req.headers?.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).send({ message: "unauthorized access" });
  }
  const token = authHeader.split(" ")[1];
  // Token Validation
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    console.log("decoded token", decoded);
    req.decoded = decoded;
    next();
  } catch (error) {
    return res.status(401).send({ message: "unauthorized access" });
  }
  console.log("token in the middleware", token);
};

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();
    // Books Collection
    const booksCollection = client.db("bookshelfDB").collection("books");
    // Users Collection
    const usersCollection = client.db("bookshelfDB").collection("users");
    // Reviews Collection
    const reviewsCollection = client.db("bookshelfDB").collection("reviews");
    // Books Related APIs
    // All Books Api
    app.get("/books", async (req, res) => {
      const cursor = booksCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });
    // Get books added by specific user
    app.get("/mybooks", verifyFirebaseToken, async (req, res) => {
      const userEmail = req.query.email;
      if (!userEmail) {
        return res.status(400).send({ message: "Email is required" });
      }
      if (userEmail !== req.decoded.email) {
        return res.status(403).send({ message: "forbidden access" });
      }
      const result = await booksCollection
        .find({ user_email: userEmail })
        .toArray();
      res.send(result);
    });
    // Add Books Api
    app.post("/books", async (req, res) => {
      const newBook = req.body;
      console.log(newBook);
      const result = await booksCollection.insertOne(newBook);
      res.send(result);
    });
    // Update books by the specific user
    app.patch("/books/:id", async (req, res) => {
      const id = req.params.id;
      const { user_email, updateData } = req.body;

      const book = await booksCollection.findOne({ _id: new ObjectId(id) });

      if (!book) {
        return res.status(404).send({ message: "Book not found." });
      }

      if (book.user_email !== user_email) {
        return res
          .status(403)
          .send({ message: "Unauthorized to update this book." });
      }

      const result = await booksCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: updateData }
      );
      res.send(result);
    });
    // Delete books by the specific user
    app.delete("/books/:id", async (req, res) => {
      const id = req.params.id;
      const { user_email } = req.body;

      const book = await booksCollection.findOne({ _id: new ObjectId(id) });

      if (!book) {
        return res.status(404).send({ message: "Book not found." });
      }

      if (book.user_email !== user_email) {
        return res
          .status(403)
          .send({ message: "Unauthorized to delete this book." });
      }

      const result = await booksCollection.deleteOne({ _id: new ObjectId(id) });
      res.send(result);
    });

    // Single Book Api
    app.get("/books/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await booksCollection.findOne(query);
      res.send(result);
    });
    // For Upvote API
    app.patch("/books/upvote/:id", async (req, res) => {
      const bookId = req.params.id;
      const { user_email } = req.body;

      const book = await booksCollection.findOne({ _id: new ObjectId(bookId) });

      if (!book) {
        return res.status(404).send({ message: "Book not found" });
      }

      if (book.user_email === user_email) {
        return res
          .status(403)
          .send({ message: "You cannot upvote your own book." });
      }

      const currentUpvote = parseInt(book.upvote || "0");
      const newUpvote = (currentUpvote + 1).toString();

      await booksCollection.updateOne(
        { _id: new ObjectId(bookId) },
        {
          $set: { upvote: newUpvote },
        }
      );

      res.send({
        success: true,
        newUpvote,
      });
    });

    // Get all reviews for a book
    app.get("/reviews", async (req, res) => {
      const cursor = reviewsCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });
    // Get all reviews for a book
    app.get("/reviews/:bookId", async (req, res) => {
      const bookId = req.params.bookId;
      const reviews = await reviewsCollection.find({ bookId }).toArray();
      res.send(reviews);
    });

    // Add a review
    app.post("/reviews", async (req, res) => {
      const { bookId, user_name, user_email, content } = req.body;

      if (!bookId || !user_name || !user_email || !content) {
        return res.status(400).send({ message: "All fields are required." });
      }

      const existing = await reviewsCollection.findOne({ bookId, user_email });

      if (existing) {
        return res
          .status(409)
          .send({ message: "You have already reviewed this book." });
      }

      const newReview = {
        bookId,
        user_name,
        user_email,
        content,
        createdAt: new Date(),
      };

      const result = await reviewsCollection.insertOne(newReview);
      res.send(result);
    });

    // Edit a review
    app.patch("/reviews/:id", async (req, res) => {
      const reviewId = req.params.id;
      const { user_email, content } = req.body;

      if (!content) {
        return res.status(400).send({ message: "Review content is required." });
      }

      // Ensure user owns the review
      const existing = await reviewsCollection.findOne({
        _id: new ObjectId(reviewId),
      });

      if (!existing) {
        return res.status(404).send({ message: "Review not found." });
      }

      if (existing.user_email !== user_email) {
        return res
          .status(403)
          .send({ message: "You are not allowed to edit this review." });
      }

      const result = await reviewsCollection.updateOne(
        { _id: new ObjectId(reviewId) },
        { $set: { content, updatedAt: new Date() } }
      );

      res.send(result);
    });

    // Delete a review
    app.delete("/reviews/:id", async (req, res) => {
      const reviewId = req.params.id;
      const { user_email } = req.body;

      const existing = await reviewsCollection.findOne({
        _id: new ObjectId(reviewId),
      });

      if (!existing) {
        return res.status(404).send({ message: "Review not found." });
      }

      if (existing.user_email !== user_email) {
        return res
          .status(403)
          .send({ message: "You are not allowed to delete this review." });
      }

      const result = await reviewsCollection.deleteOne({
        _id: new ObjectId(reviewId),
      });
      res.send(result);
    });

    // User related APIs
    // Get Users
    app.get("/users", async (req, res) => {
      const cursor = usersCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });
    // create user api
    app.post("/users", async (req, res) => {
      const userProfile = req.body;
      console.log(userProfile);
      const result = await usersCollection.insertOne(userProfile);
      res.send(result);
    });
    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Bookshelf is building!");
});

app.listen(port, () => {
  console.log(`BookShelf server is running on port ${port}`);
});
