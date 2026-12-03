import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { buildApp } from '../src/app.js'
import { prisma } from '../src/lib/prisma.js'
import { env } from '../src/config/env.js'
import { PostStatus, UserRole } from '../src/generated/prisma/client.js'

test("public posts listing", async () => {
    const app = buildApp()

    const password = "TestPassword123!"
    const testId = randomUUID()
    const authorEmail = `posts-author-${testId}@example.com`

    let authorId: string | undefined

    try {
        //--------------------------------------------------
        // 1. Create a test AUTHOR account
        // -------------------------------------------------

        const signup = await app.inject({
            method: "POST",
            url: "/api/auth/sign-up/email",
            headers: { origin: env.BETTER_AUTH_URL },
            payload: {
                name: "Posts Test Author",
                email: authorEmail,
                password
            }
        })

        assert.equal(signup.statusCode, 200)

        const author = await prisma.user.update({
            where: { email: authorEmail },
            data: { role: UserRole.AUTHOR },
            select: { id: true }
        })

        authorId = author.id

        // --------------------------------------
        // 2. Create published and draft posts
        // --------------------------------------
        
        const publishedPost = await prisma.post.create({
            data: {
                title: "Published Test Post",
                slug: `published-post-${testId}`,
                excerpt: "This is a published test post.",
                content: "Published post content.",
                status: PostStatus.PUBLISHED,
                publishedAt: new Date("2026-11-20T10:00:00.000Z"),
                authorId: author.id
            }
        })

        const secondPublishedPost = await prisma.post.create({
            data: {
                title: "Another Published Post",
                slug: `another-published-post-${testId}`,
                excerpt: "Another published test post",
                content: "Another published post content",
                status: PostStatus.PUBLISHED,
                publishedAt: new Date("2026-11-21T10:00:00.000Z"),
                authorId: author.id
            }
        })

        const draftPost = await prisma.post.create({
            data: {
                title: "Draf Test Post",
                slug: `draft-post-${testId}`,
                excerpt: "This is a draft.",
                content: "Draft post content",
                status: PostStatus.DRAFT,
                publishedAt: null,
                authorId: author.id
            }
        })

        // -------------------------------------
        // 3. Public visitors can retrive posts
        // -------------------------------------

        const response = await app.inject({
            method: "GET",
            url: "/api/posts"
        })

        assert.equal(response.statusCode, 200)

        const body = response.json()

        assert.ok(Array.isArray(body.posts))

        // Only the two published posts should be returned
        const testPublishedPostIds = body.posts
           .filter((post: { id: string }) => post.id === publishedPost.id || post.id === secondPublishedPost.id).map((post: { id: string }) => post.id)
        assert.equal(testPublishedPostIds.length, 2)
        
        const returnedPostIds = body.posts.map((post: { id: string }) => post.id)

        assert.ok(returnedPostIds.includes(publishedPost.id))
        assert.ok(returnedPostIds.includes(secondPublishedPost.id))

        // Draf posts must never appear in public listing.
        assert.ok(!returnedPostIds.includes(draftPost.id))

        // Every returned post must have PUBLISHED status
        for (const post of body.posts){
            assert.equal(post.status, PostStatus.PUBLISHED)
        }

        // ------------------------------------
        // 4. Verify the public reponse fields
        // ------------------------------------

        const returnedPublishedPost = body.posts.find((post: { id: string }) => post.id === publishedPost.id)
        
        assert.ok(returnedPublishedPost)

        assert.equal(returnedPublishedPost.title, "Published Test Post")

        assert.equal(returnedPublishedPost.slug, `published-post-${testId}`)
        
        assert.equal(returnedPublishedPost.excerpt, "This is a published test post.")


        assert.equal(returnedPublishedPost.authorId, author.id)

        assert.ok(returnedPublishedPost.publishedAt)
    } finally {
        // ---------------------------
        // 5. Clean up test data
        // ---------------------------

        if (authorId) {
            await prisma.post.deleteMany({ where: { authorId }})

            await prisma.user.deleteMany({ where: { email: authorEmail }})

            await app.close()
        }
        await app.close()
    }
})

test("get published post by slug", async () => {
    const app = buildApp()
    
    const password = "TestPassword123!"
    const testId = randomUUID()
    const authorEmail = `post-slug-author-${testId}@example.com`

    let authorId: string | undefined

try {
        //--------------------------------------------------
        // 1. Create a test AUTHOR account
        // -------------------------------------------------

        const signup = await app.inject({
            method: "POST",
            url: "/api/auth/sign-up/email",
            headers: { origin: env.BETTER_AUTH_URL },
            payload: {
                name: "Posts Test Author",
                email: authorEmail,
                password
            }
        })

        assert.equal(signup.statusCode, 200)

        const author = await prisma.user.update({
            where: { email: authorEmail },
            data: { role: UserRole.AUTHOR },
            select: { id: true }
        })

        authorId = author.id

        // --------------------------------------
        // 2. Create published and draft posts
        // --------------------------------------
        
        const publishedPost = await prisma.post.create({
            data: {
                title: "Published Test Post",
                slug: `published-post-${testId}`,
                excerpt: "This is a published test post.",
                content: "Published post content.",
                status: PostStatus.PUBLISHED,
                publishedAt: new Date("2026-11-20T10:00:00.000Z"),
                authorId: author.id
            }
        })

        // -------------------------------------
        // 3. Public visitors can retrive posts
        // -------------------------------------

        const response = await app.inject({
            method: "GET",
            url: `/api/posts/${publishedPost.slug}`
        })

        assert.equal(response.statusCode, 200)

        const body = response.json()

        assert.ok(body.post)
        
        assert.equal(body.post.id, publishedPost.id)
        assert.equal(body.post.title, publishedPost.title)
        assert.equal(body.post.slug, publishedPost.slug)
        assert.equal(body.post.excerpt, publishedPost.excerpt)
        assert.equal(body.post.content, publishedPost.content)
        assert.equal(body.post.status, publishedPost.status)
        assert.equal(body.post.status, PostStatus.PUBLISHED)
        assert.equal(body.post.authorId, author.id)

        assert.ok(body.post.publishedAt)
    } finally {
        if(authorId){ 
            await prisma.post.deleteMany({ where: { authorId } })
            await prisma.user.deleteMany({ where: { id: authorId} })
        }
        
        await app.close()
    }
})
